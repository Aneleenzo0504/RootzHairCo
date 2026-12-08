/**
 * Rootz Hair Co — data layer.
 * USE_SUPABASE = true  → Supabase tables (ERD names)
 * USE_SUPABASE = false → localStorage mock (unchanged)
 *
 * Browser console: resetMockData() or RootzData.resetMockData()
 */
(function (global) {
  "use strict";

  const USE_SUPABASE = true;

  var STORAGE_KEY = "rootzhairco_mock_db";
  var supabaseMode = false;
  var memoryDb = null;

  /* Confirmed table names from the team ERD (all uppercase) */
  var T = {
    Customer: "CUSTOMER",
    Staff: "STAFF",
    Service: "SERVICE",
    Appointment: "APPOINTMENT",
    WeddingBooking: "WEDDINGBOOKING",
    Inventory: "INVENTORY",
    Transaction: "TRANSACTION",
    InventoryTransaction: "INVENTORYTRANSACTION",
    Notification: "NOTIFICATION",
    Booking: "BOOKING",
  };
  /* Numeric identity PKs — omitted on insert so Supabase assigns them. */
  var SERIAL_PK = {
    CUSTOMER: "CustomerID",
    STAFF: "StaffID",
    SERVICE: "ServiceID",
    APPOINTMENT: "AppointmentID",
    WEDDINGBOOKING: "WeddingBookingID",
    INVENTORY: "ProductID",
    TRANSACTION: "TransactionID",
    NOTIFICATION: "NotificationID",
  };

  /* Live Supabase columns (queried 2026-08-23 via REST select=*), not the ERD. */
  var SCHEMA_COLUMNS = {
    CUSTOMER: [
      "CustomerID",
      "FirstName",
      "LastName",
      "Email",
      "Phone",
      "DateRegistered",
      "Notes",
      "LoyaltyPoints",
      "AuthUserID",
      "IsActive",
    ],
    STAFF: [
      "StaffID",
      "FirstName",
      "LastName",
      "Role",
      "Email",
      "Phone",
      "IsActive",
      "AuthUserID",
    ],
    SERVICE: ["ServiceID", "ServiceName", "Description", "Price", "Duration", "IsActive"],
    APPOINTMENT: [
      "AppointmentID",
      "CustomerID",
      "StaffID",
      "ServiceID",
      "AppointmentDate",
      "AppointmentTime",
      "Duration",
      "Status",
      "IsWedding",
      "Notes",
      "CreatedAt",
      "HairLength",
    ],
    WEDDINGBOOKING: [
      "WeddingBookingID",
      "AppointmentID",
      "WeddingDate",
      "NumberOfSessions",
      "DepositAmount",
      "WeddingStatus",
    ],
    INVENTORY: [
      "ProductID",
      "ProductName",
      "Category",
      "Supplier",
      "StockLevel",
      "MinStockLevel",
      "UnitPrice",
      "UnitCost",
      "IsActive",
    ],
    TRANSACTION: [
      "TransactionID",
      "AppointmentID",
      "CustomerID",
      "TransactionDate",
      "Amount",
      "AmountPaid",
      "PaymentMethod",
      "PaymentStatus",
      "TaxAmount",
      "DiscountAmount",
    ],
    INVENTORYTRANSACTION: ["TransactionID", "ProductID", "UnitPrice", "Quantity"],
    NOTIFICATION: ["NotificationID", "AppointmentID", "CustomerID", "Type", "SentAt", "Status"],
    BOOKING: ["BookingID", "ServiceID", "ServicePrice"],
  };
  var SCHEMA_UNAVAILABLE = "This action isn't available yet.";

  function schemaUnavailable(detail) {
    return new Error(SCHEMA_UNAVAILABLE + (detail ? " (" + detail + ")" : ""));
  }

  function pickSchemaFields(table, row) {
    var allowed = SCHEMA_COLUMNS[table];
    if (!allowed || !row) return row;
    var out = {};
    var i;
    for (i = 0; i < allowed.length; i++) {
      var key = allowed[i];
      if (Object.prototype.hasOwnProperty.call(row, key) && row[key] !== undefined) {
        out[key] = row[key];
      }
    }
    return out;
  }
  var GENERATED_STRING_ID = /^(CUST|STAFF|SRV|PROD|APT|WB|TXN|NTF)-\d+$/;
  var CANCELLATION_NOTICE_HOURS = 12;
  var CANCELLATION_FEE_ZAR = 150;
  var LOYALTY_ZAR_PER_POINT = 10;
  var SA_PHONE = /^0[1-9]\d{8}$/;
  var PERSON_NAME = /^[\p{L}][\p{L}\s'\-]{0,48}[\p{L}]$/u;
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var ACTIVE_APPT_STATUSES = { Pending: true, Confirmed: true };
  var TERMINAL_APPT_STATUSES = { Cancelled: true, Completed: true, "No-show": true };
  var BUSINESS_HOURS = {
    start: "09:00",
    end: "17:00",
    startMinutes: 9 * 60,
    endMinutes: 17 * 60,
  };

  /* ------------------------------------------------------------------ */
  /* Persistence                                                         */
  /* ------------------------------------------------------------------ */

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function loadDb() {
    if (supabaseMode) return memoryDb;
    var raw = global.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      var seeded = buildSeed();
      saveDb(seeded);
      return seeded;
    }
    return JSON.parse(raw);
  }

  function saveDb(db) {
    if (supabaseMode) {
      memoryDb = db;
      return;
    }
    global.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  }

  function nextId(db, prefix) {
    try {
      db.counters[prefix] = Number(db.counters[prefix] || 0) + 1;
      if (supabaseMode) return "__tmp_" + prefix + "_" + db.counters[prefix];
      var n = String(db.counters[prefix]);
      while (n.length < 3) n = "0" + n;
      return prefix + "-" + n;
    } catch (err) {
      console.error("nextId failed", { prefix: prefix, counters: db && db.counters, error: err });
      throw err;
    }
  }

  function isTempId(value) {
    return typeof value === "string" && value.indexOf("__tmp_") === 0;
  }

  function schemaSelectList(table) {
    var cols = SCHEMA_COLUMNS[table];
    return cols && cols.length ? cols.join(",") : "*";
  }

  function rowField(row, field) {
    if (!row) return undefined;
    if (row[field] != null) return row[field];
    var wanted = String(field).toLowerCase();
    var keys = Object.keys(row);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === wanted) return row[keys[i]];
    }
    return undefined;
  }

  function findById(list, idField, id) {
    if (id == null || id === "") return null;
    var wanted = String(id);
    for (var i = 0; i < (list || []).length; i++) {
      var value = rowField(list[i], idField);
      if (value != null && String(value) === wanted) return list[i];
    }
    return null;
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function localDateYmd() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return (
      d.getFullYear() +
      "-" +
      (m < 10 ? "0" : "") +
      m +
      "-" +
      (day < 10 ? "0" : "") +
      day
    );
  }

  /* ------------------------------------------------------------------ */
  /* Seed data (first load / reset)                                      */
  /* ------------------------------------------------------------------ */

  function buildSeed() {
    return {
      counters: {
        CUST: 5,
        STAFF: 2,
        SRV: 6,
        PROD: 8,
        APT: 10,
        WB: 2,
        TXN: 7,
        INVTXN: 3,
        NTF: 4,
      },
      customers: [
        {
          CustomerID: "CUST-001",
          FirstName: "Nomsa",
          LastName: "Khumalo",
          Email: "nomsa.khumalo@email.com",
          Phone: "0821234567",
          DateRegistered: "2025-11-04",
          Notes: "Prefers early morning slots. Sensitive scalp.",
          LoyaltyPoints: 35,
          IsArchived: false,
          IsActive: true,
          AuthUserID: null,
        },
        {
          CustomerID: "CUST-002",
          FirstName: "Johan",
          LastName: "van der Merwe",
          Email: "johan.vdm@email.com",
          Phone: "0834567890",
          DateRegistered: "2026-01-18",
          Notes: "Regular 4-weekly cut.",
          LoyaltyPoints: 18,
          IsArchived: false,
          IsActive: true,
          AuthUserID: null,
        },
        {
          CustomerID: "CUST-003",
          FirstName: "Priya",
          LastName: "Naidoo",
          Email: "priya.naidoo@email.com",
          Phone: "0718893344",
          DateRegistered: "2025-08-22",
          Notes: "Bridal client — September wedding.",
          LoyaltyPoints: 85,
          IsArchived: false,
          IsActive: true,
          AuthUserID: null,
        },
        {
          CustomerID: "CUST-004",
          FirstName: "Zanele",
          LastName: "Dube",
          Email: "zanele.dube@email.com",
          Phone: "0842210099",
          DateRegistered: "2026-03-09",
          Notes: "Interested in balayage maintenance.",
          LoyaltyPoints: 0,
          IsArchived: false,
          IsActive: true,
          AuthUserID: null,
        },
        {
          CustomerID: "CUST-005",
          FirstName: "Michael",
          LastName: "Botha",
          Email: "michael.botha@email.com",
          Phone: "0725567188",
          DateRegistered: "2026-06-02",
          Notes: "Missed last appointment — follow up before rebooking.",
          LoyaltyPoints: 0,
          IsArchived: false,
          IsActive: true,
          AuthUserID: null,
        },
      ],
      staff: [
        {
          StaffID: "STAFF-001",
          FirstName: "Rachel",
          LastName: "Carey-Walker",
          Role: "Owner",
          Email: "rachel@rootzhairco.co.za",
          Phone: "0820001001",
          IsActive: true,
          AuthUserID: null,
        },
        {
          StaffID: "STAFF-002",
          FirstName: "Lindiwe",
          LastName: "Sithole",
          Role: "Assistant",
          Email: "lindiwe@rootzhairco.co.za",
          Phone: "0820001002",
          IsActive: true,
          AuthUserID: null,
        },
      ],
      services: [
        {
          ServiceID: "SRV-001",
          ServiceName: "Women's Cut & Blow",
          Description: "Consultation, cut and blow-dry finish.",
          Price: 350,
          Duration: 60,
          IsActive: true,
        },
        {
          ServiceID: "SRV-002",
          ServiceName: "Men's Cut",
          Description: "Clipper and scissor cut with style finish.",
          Price: 180,
          Duration: 30,
          IsActive: true,
        },
        {
          ServiceID: "SRV-003",
          ServiceName: "Full Colour",
          Description: "Global permanent colour, rinse and blow-dry.",
          Price: 850,
          Duration: 120,
          IsActive: true,
        },
        {
          ServiceID: "SRV-004",
          ServiceName: "Balayage",
          Description: "Hand-painted highlights with toner and treatment.",
          Price: 1200,
          Duration: 150,
          IsActive: true,
        },
        {
          ServiceID: "SRV-005",
          ServiceName: "Bridal Trial",
          Description: "Wedding-day hair trial including finish and photos.",
          Price: 650,
          Duration: 90,
          IsActive: true,
        },
        {
          ServiceID: "SRV-006",
          ServiceName: "Keratin Treatment",
          Description: "Smoothing keratin service, 12-week results.",
          Price: 1800,
          Duration: 180,
          IsActive: true,
        },
      ],
      appointments: [
        {
          AppointmentID: "APT-001",
          CustomerID: "CUST-001",
          StaffID: "STAFF-002",
          ServiceID: "SRV-001",
          AppointmentDate: "2026-08-10",
          AppointmentTime: "09:00",
          Duration: 60,
          HairLength: "Shoulder Length (Lob)",
          Status: "Completed",
          IsWedding: false,
          Notes: "Trim and layers.",
          CreatedAt: "2026-08-03T08:12:00.000Z",
        },
        {
          AppointmentID: "APT-002",
          CustomerID: "CUST-002",
          StaffID: "STAFF-002",
          ServiceID: "SRV-002",
          AppointmentDate: "2026-08-12",
          AppointmentTime: "11:00",
          Duration: 30,
          HairLength: "Buzz Cut",
          Status: "Completed",
          IsWedding: false,
          Notes: "",
          CreatedAt: "2026-08-05T10:00:00.000Z",
        },
        {
          AppointmentID: "APT-003",
          CustomerID: "CUST-003",
          StaffID: "STAFF-001",
          ServiceID: "SRV-003",
          AppointmentDate: "2026-08-15",
          AppointmentTime: "14:00",
          Duration: 120,
          HairLength: "Mid-Back Length",
          Status: "Completed",
          IsWedding: false,
          Notes: "Shade 4.0 refresh.",
          CreatedAt: "2026-08-01T09:30:00.000Z",
        },
        {
          AppointmentID: "APT-004",
          CustomerID: "CUST-004",
          StaffID: "STAFF-002",
          ServiceID: "SRV-004",
          AppointmentDate: "2026-08-18",
          AppointmentTime: "10:00",
          Duration: 150,
          HairLength: "Armpit Length",
          Status: "Completed",
          IsWedding: false,
          Notes: "Partial payment outstanding.",
          CreatedAt: "2026-08-08T14:22:00.000Z",
        },
        {
          AppointmentID: "APT-005",
          CustomerID: "CUST-005",
          StaffID: "STAFF-002",
          ServiceID: "SRV-001",
          AppointmentDate: "2026-08-20",
          AppointmentTime: "16:00",
          Duration: 60,
          HairLength: "Chin Length (Bob)",
          Status: "No-show",
          IsWedding: false,
          Notes: "Did not arrive; no call.",
          CreatedAt: "2026-08-14T11:05:00.000Z",
        },
        {
          AppointmentID: "APT-006",
          CustomerID: "CUST-001",
          StaffID: "STAFF-001",
          ServiceID: "SRV-005",
          AppointmentDate: "2026-08-25",
          AppointmentTime: "10:00",
          Duration: 90,
          HairLength: "Tailbone Length",
          Status: "Confirmed",
          IsWedding: true,
          Notes: "Bridal trial for 17 Oct wedding.",
          CreatedAt: "2026-07-20T16:00:00.000Z",
        },
        {
          AppointmentID: "APT-007",
          CustomerID: "CUST-002",
          StaffID: "STAFF-002",
          ServiceID: "SRV-006",
          AppointmentDate: "2026-08-24",
          AppointmentTime: "09:30",
          Duration: 180,
          HairLength: "Mid-Back Length",
          Status: "Confirmed",
          IsWedding: false,
          Notes: "First keratin treatment.",
          CreatedAt: "2026-08-16T09:00:00.000Z",
        },
        {
          AppointmentID: "APT-008",
          CustomerID: "CUST-003",
          StaffID: "STAFF-001",
          ServiceID: "SRV-005",
          AppointmentDate: "2026-09-01",
          AppointmentTime: "11:00",
          Duration: 90,
          HairLength: "Armpit Length",
          Status: "Confirmed",
          IsWedding: true,
          Notes: "Bridal trial for 12 Sep wedding.",
          CreatedAt: "2026-07-28T12:40:00.000Z",
        },
        {
          AppointmentID: "APT-009",
          CustomerID: "CUST-004",
          StaffID: "STAFF-002",
          ServiceID: "SRV-002",
          AppointmentDate: "2026-08-28",
          AppointmentTime: "10:00",
          Duration: 30,
          HairLength: "Ear Length (Pixie)",
          Status: "Pending",
          IsWedding: false,
          Notes: "Walk-in request awaiting confirm.",
          CreatedAt: "2026-08-21T18:10:00.000Z",
        },
        {
          AppointmentID: "APT-010",
          CustomerID: "CUST-005",
          StaffID: "STAFF-001",
          ServiceID: "SRV-003",
          AppointmentDate: "2026-09-05",
          AppointmentTime: "15:00",
          Duration: 120,
          HairLength: "Shoulder Length (Lob)",
          Status: "Pending",
          IsWedding: false,
          Notes: "Rebook after no-show.",
          CreatedAt: "2026-08-21T08:45:00.000Z",
        },
      ],
      weddingBookings: [
        {
          WeddingBookingID: "WB-001",
          AppointmentID: "APT-006",
          CustomerID: "CUST-001",
          WeddingDate: "2026-10-17",
          NumberOfSessions: 3,
          DepositAmount: 2500,
          WeddingStatus: "Confirmed",
          ServiceIDs: ["SRV-005", "SRV-004"],
          ProductIDs: ["PROD-008"],
          EstimatedTotal: 2015,
          OriginalPaymentMethod: "EFT",
          DepositTransactionID: "TXN-005",
        },
        {
          WeddingBookingID: "WB-002",
          AppointmentID: "APT-008",
          CustomerID: "CUST-003",
          WeddingDate: "2026-09-12",
          NumberOfSessions: 2,
          DepositAmount: 1800,
          WeddingStatus: "In Progress",
          ServiceIDs: ["SRV-005", "SRV-001"],
          ProductIDs: ["PROD-002", "PROD-008"],
          EstimatedTotal: 1360,
          OriginalPaymentMethod: "Card",
          DepositTransactionID: "TXN-006",
        },
      ],
      inventory: [
        // Locally-added field group (not yet in the team ERD):
        // Supplier, UnitCost, SellingPrice, Quantity, Description, LastUpdated.
        // UnitPrice and CostPrice are kept as-is so existing logic is not lost.
        {
          ProductID: "PROD-001",
          ProductName: "Moisture Repair Shampoo",
          Description: "Daily cleanse for dry or colour-treated hair.",
          Category: "Hair Care",
          Supplier: "L'Oréal Professionnel",
          StockLevel: 24,
          Quantity: 24,
          MinStockLevel: 8,
          UnitPrice: 180,
          CostPrice: 95,
          UnitCost: 95,
          SellingPrice: 180,
          LastUpdated: "2026-08-18T09:12:00.000Z",
          IsActive: true,
        },
        {
          ProductID: "PROD-002",
          ProductName: "Moisture Repair Conditioner",
          Description: "Rich conditioner to seal the cuticle after shampoo.",
          Category: "Hair Care",
          Supplier: "L'Oréal Professionnel",
          StockLevel: 18,
          Quantity: 18,
          MinStockLevel: 8,
          UnitPrice: 195,
          CostPrice: 105,
          UnitCost: 105,
          SellingPrice: 195,
          LastUpdated: "2026-08-18T09:12:00.000Z",
          IsActive: true,
        },
        {
          ProductID: "PROD-003",
          ProductName: "Argan Oil Serum",
          Description: "Lightweight shine oil for ends and blow-dry finish.",
          Category: "Hair Care",
          Supplier: "MoroccanOil",
          StockLevel: 6,
          Quantity: 6,
          MinStockLevel: 10,
          UnitPrice: 280,
          CostPrice: 150,
          UnitCost: 150,
          SellingPrice: 280,
          LastUpdated: "2026-08-20T14:40:00.000Z",
          IsActive: true,
        },
        {
          ProductID: "PROD-004",
          ProductName: "Permanent Colour 4.0",
          Description: "Professional 4.0 brown for global colour services.",
          Category: "Colour",
          Supplier: "Wella Professionals",
          StockLevel: 11,
          Quantity: 11,
          MinStockLevel: 5,
          UnitPrice: 95,
          CostPrice: 48,
          UnitCost: 48,
          SellingPrice: 95,
          LastUpdated: "2026-08-15T16:05:00.000Z",
          IsActive: true,
        },
        {
          ProductID: "PROD-005",
          ProductName: "Bleach Powder",
          Description: "Dust-free bleach for highlights and balayage.",
          Category: "Colour",
          Supplier: "Wella Professionals",
          StockLevel: 2,
          Quantity: 2,
          MinStockLevel: 6,
          UnitPrice: 140,
          CostPrice: 70,
          UnitCost: 70,
          SellingPrice: 140,
          LastUpdated: "2026-08-15T16:05:00.000Z",
          IsActive: true,
        },
        {
          ProductID: "PROD-006",
          ProductName: "Bond Builder Treatment",
          Description: "In-salon bond repair used with colour and bleach.",
          Category: "Treatment",
          Supplier: "Olaplex",
          StockLevel: 14,
          Quantity: 14,
          MinStockLevel: 5,
          UnitPrice: 220,
          CostPrice: 125,
          UnitCost: 125,
          SellingPrice: 220,
          LastUpdated: "2026-08-18T11:22:00.000Z",
          IsActive: true,
        },
        {
          ProductID: "PROD-007",
          ProductName: "Ceramic Round Brush",
          Description: "Heat-retaining brush for blow-dry volume.",
          Category: "Equipment",
          Supplier: "Denman",
          StockLevel: 8,
          Quantity: 8,
          MinStockLevel: 2,
          UnitPrice: 350,
          CostPrice: 180,
          UnitCost: 180,
          SellingPrice: 350,
          LastUpdated: "2026-07-30T08:00:00.000Z",
          IsActive: true,
        },
        {
          ProductID: "PROD-008",
          ProductName: "Rootz Signature Hair Mist",
          Description: "Retail finishing mist with the salon’s signature scent.",
          Category: "Retail",
          Supplier: "Rootz Hair Co",
          StockLevel: 20,
          Quantity: 20,
          MinStockLevel: 8,
          UnitPrice: 165,
          CostPrice: 55,
          UnitCost: 55,
          SellingPrice: 165,
          LastUpdated: "2026-08-12T10:18:00.000Z",
          IsActive: true,
        },
      ],
      transactions: [
        {
          TransactionID: "TXN-001",
          AppointmentID: "APT-001",
          CustomerID: "CUST-001",
          TransactionDate: "2026-08-10",
          Amount: 350,
          AmountPaid: 350,
          PaymentMethod: "Card",
          PaymentStatus: "Paid",
          TaxAmount: 45.65,
          DiscountAmount: 0,
          LoyaltyPointsAwarded: 35,
        },
        {
          TransactionID: "TXN-002",
          AppointmentID: "APT-002",
          CustomerID: "CUST-002",
          TransactionDate: "2026-08-12",
          Amount: 180,
          AmountPaid: 180,
          PaymentMethod: "Cash",
          PaymentStatus: "Paid",
          TaxAmount: 23.48,
          DiscountAmount: 0,
          LoyaltyPointsAwarded: 18,
        },
        {
          TransactionID: "TXN-003",
          AppointmentID: "APT-003",
          CustomerID: "CUST-003",
          TransactionDate: "2026-08-15",
          Amount: 850,
          AmountPaid: 850,
          PaymentMethod: "Card",
          PaymentStatus: "Paid",
          TaxAmount: 110.87,
          DiscountAmount: 0,
          LoyaltyPointsAwarded: 85,
        },
        {
          TransactionID: "TXN-004",
          AppointmentID: "APT-004",
          CustomerID: "CUST-004",
          TransactionDate: "2026-08-18",
          Amount: 1200,
          AmountPaid: 600,
          PaymentMethod: "Card",
          PaymentStatus: "Partial",
          TaxAmount: 156.52,
          DiscountAmount: 0,
          LoyaltyPointsAwarded: 0,
        },
        {
          TransactionID: "TXN-005",
          AppointmentID: "APT-006",
          CustomerID: "CUST-001",
          TransactionDate: "2026-07-20",
          Amount: 2500,
          AmountPaid: 2500,
          PaymentMethod: "EFT",
          PaymentStatus: "Paid",
          TaxAmount: 326.09,
          DiscountAmount: 0,
          IsWeddingDeposit: true,
          LoyaltyPointsAwarded: 0,
        },
        {
          TransactionID: "TXN-006",
          AppointmentID: "APT-008",
          CustomerID: "CUST-003",
          TransactionDate: "2026-07-28",
          Amount: 1800,
          AmountPaid: 1800,
          PaymentMethod: "Card",
          PaymentStatus: "Paid",
          TaxAmount: 234.78,
          DiscountAmount: 0,
          IsWeddingDeposit: true,
          LoyaltyPointsAwarded: 0,
          OriginalPaymentMethod: "Card",
        },
        {
          TransactionID: "TXN-007",
          AppointmentID: "APT-007",
          CustomerID: "CUST-002",
          TransactionDate: "2026-08-16",
          Amount: 1800,
          AmountPaid: 0,
          PaymentMethod: "Card",
          PaymentStatus: "Unpaid",
          TaxAmount: 234.78,
          DiscountAmount: 0,
          LoyaltyPointsAwarded: 0,
        },
      ],
      inventoryTransactions: [
        {
          InventoryID: "PROD-004",
          TransactionID: "TXN-003",
          UnitPrice: 95,
          Quantity: 1,
        },
        {
          InventoryID: "PROD-005",
          TransactionID: "TXN-003",
          UnitPrice: 140,
          Quantity: 1,
        },
        {
          InventoryID: "PROD-006",
          TransactionID: "TXN-004",
          UnitPrice: 220,
          Quantity: 1,
        },
      ],
      notifications: [
        {
          NotificationID: "NTF-001",
          AppointmentID: "APT-006",
          CustomerID: "CUST-001",
          Type: "Reminder24h",
          SentAt: "2026-08-24T10:00:00.000Z",
          Status: "Scheduled",
        },
        {
          NotificationID: "NTF-002",
          AppointmentID: "APT-007",
          CustomerID: "CUST-002",
          Type: "Reminder24h",
          SentAt: "2026-08-23T09:30:00.000Z",
          Status: "Scheduled",
        },
        {
          NotificationID: "NTF-003",
          AppointmentID: "APT-008",
          CustomerID: "CUST-003",
          Type: "Reminder24h",
          SentAt: "2026-08-31T11:00:00.000Z",
          Status: "Scheduled",
        },
        {
          NotificationID: "NTF-004",
          AppointmentID: "APT-001",
          CustomerID: "CUST-001",
          Type: "Reminder24h",
          SentAt: "2026-08-09T09:00:00.000Z",
          Status: "Sent",
        },
      ],
    };
  }

  /* ------------------------------------------------------------------ */
  /* Time / conflict helpers                                             */
  /* ------------------------------------------------------------------ */

  function viewerCustomerId() {
    var auth = global.RootzAuth;
    var user = auth && typeof auth.getCurrentUser === "function" ? auth.getCurrentUser() : null;
    if (user && user.Role === "Client" && user.CustomerID) return user.CustomerID;
    return null;
  }

  function assertClientOwnsAppointment(appointment) {
    var customerId = viewerCustomerId();
    if (customerId && String(appointment.CustomerID) !== String(customerId)) {
      throw new Error("You can only manage your own appointments.");
    }
  }

  function assertCanViewCustomer(customerId) {
    var viewerId = viewerCustomerId();
    if (viewerId && String(viewerId) !== String(customerId)) {
      throw new Error("You can only view your own profile.");
    }
  }

  function scopeAppointmentsForViewer(rows) {
    var customerId = viewerCustomerId();
    if (!customerId) return rows || [];
    return (rows || []).filter(function (row) {
      return row.CustomerID === customerId;
    });
  }

  function timeToMinutes(time) {
    var parts = String(time).split(":");
    return Number(parts[0]) * 60 + Number(parts[1] || 0);
  }

  function appointmentStart(appt) {
    return new Date(appt.AppointmentDate + "T" + appt.AppointmentTime);
  }

  function slotsOverlap(dateA, timeA, durA, dateB, timeB, durB) {
    if (dateA !== dateB) return false;
    var startA = timeToMinutes(timeA);
    var endA = startA + Number(durA);
    var startB = timeToMinutes(timeB);
    var endB = startB + Number(durB);
    return startA < endB && startB < endA;
  }

  function isActiveAppointment(appt) {
    return !!ACTIVE_APPT_STATUSES[appt.Status];
  }

  function staffBusyIntervals(appointments, staffId, date) {
    var intervals = [];
    for (var i = 0; i < appointments.length; i++) {
      var appt = appointments[i];
      if (String(appt.StaffID) !== String(staffId) || String(appt.AppointmentDate) !== String(date)) continue;
      if (!isActiveAppointment(appt)) continue;
      var start = timeToMinutes(appt.AppointmentTime);
      intervals.push({ start: start, end: start + Number(appt.Duration || 0) });
    }
    intervals.sort(function (a, b) {
      return a.start - b.start;
    });
    var merged = [];
    for (var j = 0; j < intervals.length; j++) {
      var cur = intervals[j];
      var last = merged[merged.length - 1];
      if (!last || cur.start > last.end) {
        merged.push({ start: cur.start, end: cur.end });
      } else {
        last.end = Math.max(last.end, cur.end);
      }
    }
    return merged;
  }

  function staffHasOpenSlot(appointments, staffId, date, durationMinutes) {
    var need = Number(durationMinutes);
    if (!(need > 0)) return true;
    var open = BUSINESS_HOURS.startMinutes;
    var close = BUSINESS_HOURS.endMinutes;
    if (need > close - open) return false;
    var merged = staffBusyIntervals(appointments, staffId, date);
    var cursor = open;
    for (var i = 0; i < merged.length; i++) {
      var start = Math.max(merged[i].start, open);
      var end = Math.min(merged[i].end, close);
      if (end <= open || start >= close) continue;
      if (start - cursor >= need) return true;
      cursor = Math.max(cursor, end);
    }
    return close - cursor >= need;
  }

  function isDateFullyBooked(appointments, staffList, date, durationMinutes) {
    var active = [];
    for (var i = 0; i < (staffList || []).length; i++) {
      if (staffList[i].IsActive) active.push(staffList[i]);
    }
    if (!active.length) return true;
    for (var j = 0; j < active.length; j++) {
      if (staffHasOpenSlot(appointments, active[j].StaffID, date, durationMinutes)) {
        return false;
      }
    }
    return true;
  }

  function hoursUntilAppointment(appt) {
    return (appointmentStart(appt).getTime() - Date.now()) / 36e5;
  }

  function vatInclusive(amount) {
    return Math.round(((Number(amount) * 15) / 115) * 100) / 100;
  }

  function loyaltyFromPaid(amountPaid) {
    return Math.floor(Number(amountPaid) / LOYALTY_ZAR_PER_POINT);
  }

  function paymentStatusFrom(amount, amountPaid) {
    var a = Number(amount);
    var p = Number(amountPaid);
    if (p <= 0) return "Unpaid";
    if (p + 0.001 >= a) return "Paid";
    return "Partial";
  }

  var SALE_PAYMENT_METHODS = ["Cash", "Card", "EFT"];
  var VAT_RATE = 0.15;

  function moneyRound(n) {
    return Math.round(Number(n) * 100) / 100;
  }

  function assertSalePaymentMethod(method) {
    var wanted = String(method || "").trim();
    var i;
    for (i = 0; i < SALE_PAYMENT_METHODS.length; i++) {
      if (SALE_PAYMENT_METHODS[i].toLowerCase() === wanted.toLowerCase()) {
        return SALE_PAYMENT_METHODS[i];
      }
    }
    throw new Error("Payment method must be Cash, Card, or EFT.");
  }

  function applyCheckoutTotals(subtotal, discountAmount) {
    var sub = moneyRound(subtotal);
    var discount = moneyRound(discountAmount || 0);
    if (discount < 0) discount = 0;
    if (discount - sub > 0.001) {
      throw new Error("Discount cannot exceed the amount before tax.");
    }
    var net = moneyRound(sub - discount);
    var tax = moneyRound(net * VAT_RATE);
    return {
      Subtotal: sub,
      Discount: discount,
      Taxable: net,
      Tax: tax,
      Total: moneyRound(net + tax),
    };
  }

  function isStockPurchaseTxn(txn) {
    return String((txn && txn.PaymentMethod) || "").toLowerCase() === "stock purchase";
  }

  function isRefundLookalike(txn) {
    if (!txn || isLoyaltyRedemptionTxn(txn)) return false;
    var discount = Number(txn.DiscountAmount || 0);
    var amount = Number(txn.Amount || 0);
    return discount > 0 && Math.abs(discount - amount) < 0.001;
  }

  /* ------------------------------------------------------------------ */
  /* Customers                                                           */
  /* ------------------------------------------------------------------ */

  function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function normalizePhone(phone) {
    return String(phone || "").replace(/\s+/g, "");
  }

  function assertCustomerUniqueness(db, email, phone, excludeId) {
    var em = normalizeEmail(email);
    var ph = normalizePhone(phone);
    for (var i = 0; i < db.customers.length; i++) {
      var c = db.customers[i];
      if (c.CustomerID === excludeId) continue;
      if (normalizeEmail(c.Email) === em) {
        throw new Error("A customer with this email already exists.");
      }
      if (normalizePhone(c.Phone) === ph) {
        throw new Error("A customer with this phone number already exists.");
      }
    }
  }

  function assertEmailUnused(db, email, exclude) {
    exclude = exclude || {};
    var em = normalizeEmail(email);
    if (!em) throw new Error("Email is required.");
    var i;
    for (i = 0; i < (db.staff || []).length; i++) {
      var s = db.staff[i];
      if (exclude.StaffID != null && String(s.StaffID) === String(exclude.StaffID)) continue;
      if (normalizeEmail(s.Email) === em) {
        throw new Error("That email is already in use.");
      }
    }
    for (i = 0; i < (db.customers || []).length; i++) {
      var c = db.customers[i];
      if (exclude.CustomerID != null && String(c.CustomerID) === String(exclude.CustomerID)) continue;
      if (normalizeEmail(c.Email) === em) {
        throw new Error("That email is already in use.");
      }
    }
  }

  function requireOwnerActor() {
    var auth = global.RootzAuth;
    var user = auth && typeof auth.getCurrentUser === "function" ? auth.getCurrentUser() : null;
    if (!user || user.Role !== "Owner") {
      throw new Error("Only the owner can manage user accounts.");
    }
    return user;
  }

  function accountIsActive(record) {
    if (!record) return false;
    return record.IsActive !== false;
  }

  function assertPersonName(value, label) {
    var name = String(value || "").trim().replace(/\s+/g, " ");
    if (!name) throw new Error(label + " is required.");
    if (name.length < 2 || name.length > 50) {
      throw new Error(label + " must be 2 to 50 characters.");
    }
    if (!PERSON_NAME.test(name)) {
      throw new Error(label + " may only contain letters, spaces, hyphens and apostrophes.");
    }
    return name;
  }

  function validateCustomerFields(data, isCreate) {
    var first = (data.FirstName || "").trim().replace(/\s+/g, " ");
    var last = (data.LastName || "").trim().replace(/\s+/g, " ");
    var email = normalizeEmail(data.Email);
    var phone = normalizePhone(data.Phone);
    if (isCreate || data.FirstName != null) first = assertPersonName(first, "First name");
    if (isCreate || data.LastName != null) last = assertPersonName(last, "Last name");
    if (isCreate) {
      if (!email) throw new Error("Email is required.");
      if (!phone) throw new Error("Phone is required.");
    }
    if (data.Email != null && !EMAIL.test(email)) {
      throw new Error("Enter a valid email address.");
    }
    if (data.Phone != null && !SA_PHONE.test(phone)) {
      throw new Error("Phone must be a 10-digit SA number starting with 0.");
    }
    return { first: first, last: last, email: email, phone: phone };
  }

  function hasUpcomingAppointments(db, customerId) {
    for (var i = 0; i < db.appointments.length; i++) {
      var a = db.appointments[i];
      if (String(a.CustomerID) !== String(customerId)) continue;
      if (!isActiveAppointment(a)) continue;
      if (appointmentStart(a).getTime() >= Date.now()) return true;
    }
    return false;
  }

  async function getCustomers() {
    var rows = clone(loadDb().customers);
    var scopedId = viewerCustomerId();
    if (!scopedId) return rows;
    return rows.filter(function (row) {
      return String(row.CustomerID) === String(scopedId);
    });
  }

  async function getCustomerById(id) {
    var row = findById(loadDb().customers, "CustomerID", id);
    return row ? clone(row) : null;
  }

  async function createCustomer(data) {
    data = data || {};
    var fields = validateCustomerFields(data, true);
    var db = loadDb();
    assertCustomerUniqueness(db, fields.email, fields.phone, null);
    assertEmailUnused(db, fields.email, null);
    var customer = {
      CustomerID: nextId(db, "CUST"),
      FirstName: fields.first,
      LastName: fields.last,
      Email: fields.email,
      Phone: fields.phone,
      DateRegistered: (data.DateRegistered || localDateYmd()).slice(0, 10),
      Notes: data.Notes || "",
      LoyaltyPoints: 0,
      AuthUserID: data.AuthUserID || null,
      IsActive: data.IsActive !== false,
    };
    db.customers.push(customer);
    saveDb(db);
    return clone(customer);
  }

  async function updateCustomer(id, data) {
    data = data || {};
    var db = loadDb();
    var customer = findById(db.customers, "CustomerID", id);
    if (!customer) throw new Error("Customer not found.");

    if (data.PopiaDeleteRequested === true) {
      if (hasUpcomingAppointments(db, id)) {
        throw new Error("Cannot delete client data while upcoming appointments exist.");
      }
      customer.FirstName = "Deleted";
      customer.LastName = "Client";
      customer.Email = "deleted+" + id.toLowerCase() + "@invalid.local";
      customer.Phone = "0000000000";
      customer.Notes = "";
      saveDb(db);
      return clone(customer);
    }

    var nextEmail = data.Email != null ? normalizeEmail(data.Email) : customer.Email;
    var nextPhone = data.Phone != null ? normalizePhone(data.Phone) : customer.Phone;
    if (data.Email != null || data.Phone != null) {
      if (data.Email != null && !EMAIL.test(nextEmail)) {
        throw new Error("Enter a valid email address.");
      }
      if (data.Phone != null && !SA_PHONE.test(nextPhone)) {
        throw new Error("Phone must be a 10-digit SA number starting with 0.");
      }
      assertCustomerUniqueness(db, nextEmail, nextPhone, id);
      if (data.Email != null) assertEmailUnused(db, nextEmail, { CustomerID: id });
    }
    if (data.FirstName != null) assertPersonName(data.FirstName, "First name");
    if (data.LastName != null) assertPersonName(data.LastName, "Last name");

    var allowed = [
      "FirstName",
      "LastName",
      "Email",
      "Phone",
      "Notes",
      "DateRegistered",
      "AuthUserID",
      "IsActive",
    ];
    for (var i = 0; i < allowed.length; i++) {
      var key = allowed[i];
      if (data[key] !== undefined) {
        if (key === "Email") customer[key] = nextEmail;
        else if (key === "Phone") customer[key] = nextPhone;
        else if (key === "FirstName" || key === "LastName") {
          customer[key] = assertPersonName(data[key], key === "FirstName" ? "First name" : "Last name");
        } else customer[key] = data[key];
      }
    }

    saveDb(db);
    return clone(customer);
  }

  async function registerCustomer(data) {
    data = data || {};
    return createCustomer({
      FirstName: data.FirstName,
      LastName: data.LastName,
      Email: data.Email,
      Phone: data.Phone,
      DateRegistered: localDateYmd(),
      AuthUserID: data.AuthUserID || null,
      IsActive: true,
    });
  }

  async function updateProfile(id, data) {
    return updateCustomer(id, data);
  }

  async function archiveProfile(id) {
    var db = loadDb();
    var customer = findById(db.customers, "CustomerID", id);
    if (!customer) throw new Error("Customer not found.");
    if (hasUpcomingAppointments(db, id)) {
      throw new Error(
        "Cannot archive a client who has pending or confirmed upcoming appointments."
      );
    }
    customer.IsActive = false;
    saveDb(db);
    return clone(customer);
  }

  /* ------------------------------------------------------------------ */
  /* Staff & services                                                    */
  /* ------------------------------------------------------------------ */

  function findAccountByAuth(authUserId, email) {
    var db = loadDb();
    var i;
    if (authUserId) {
      for (i = 0; i < (db.staff || []).length; i++) {
        if (String(db.staff[i].AuthUserID || "") === String(authUserId)) {
          return { Kind: "Staff", Role: db.staff[i].Role, Record: clone(db.staff[i]) };
        }
      }
      for (i = 0; i < (db.customers || []).length; i++) {
        if (String(db.customers[i].AuthUserID || "") === String(authUserId)) {
          return { Kind: "Customer", Role: "Client", Record: clone(db.customers[i]) };
        }
      }
    }
    var em = normalizeEmail(email);
    if (em) {
      for (i = 0; i < (db.staff || []).length; i++) {
        if (normalizeEmail(db.staff[i].Email) === em) {
          return { Kind: "Staff", Role: db.staff[i].Role, Record: clone(db.staff[i]), LinkedByEmail: true };
        }
      }
      for (i = 0; i < (db.customers || []).length; i++) {
        if (normalizeEmail(db.customers[i].Email) === em) {
          return { Kind: "Customer", Role: "Client", Record: clone(db.customers[i]), LinkedByEmail: true };
        }
      }
    }
    return null;
  }

  function linkAuthUserId(kind, id, authUserId) {
    var db = loadDb();
    var row =
      kind === "Staff"
        ? findById(db.staff, "StaffID", id)
        : findById(db.customers, "CustomerID", id);
    if (!row) throw new Error("Account not found.");
    row.AuthUserID = authUserId;
    saveDb(db);
    return clone(row);
  }

  function createStaffMember(data) {
    requireOwnerActor();
    data = data || {};
    var fields = validateCustomerFields(data, true);
    var db = loadDb();
    assertEmailUnused(db, fields.email, null);
    var role = String(data.Role || "Assistant");
    if (role !== "Owner" && role !== "Assistant") {
      throw new Error("Role must be Owner or Assistant.");
    }
    var staff = {
      StaffID: nextId(db, "STAFF"),
      FirstName: fields.first,
      LastName: fields.last,
      Email: fields.email,
      Phone: fields.phone,
      Role: role,
      IsActive: true,
      AuthUserID: data.AuthUserID || null,
    };
    db.staff.push(staff);
    saveDb(db);
    return clone(staff);
  }

  function updateStaffMember(id, data) {
    data = data || {};
    var db = loadDb();
    var staff = findById(db.staff, "StaffID", id);
    if (!staff) throw new Error("Staff member not found.");
    if (data.Email != null) {
      var email = normalizeEmail(data.Email);
      if (!EMAIL.test(email)) throw new Error("Enter a valid email address.");
      assertEmailUnused(db, email, { StaffID: id });
      staff.Email = email;
    }
    if (data.Phone != null) {
      var phone = normalizePhone(data.Phone);
      if (!SA_PHONE.test(phone)) {
        throw new Error("Phone must be a 10-digit SA number starting with 0.");
      }
      staff.Phone = phone;
    }
    if (data.FirstName != null) staff.FirstName = assertPersonName(data.FirstName, "First name");
    if (data.LastName != null) staff.LastName = assertPersonName(data.LastName, "Last name");
    if (data.AuthUserID !== undefined) staff.AuthUserID = data.AuthUserID;
    if (data.IsActive != null) staff.IsActive = !!data.IsActive;
    if (data.Role != null) {
      requireOwnerActor();
      var nextRole = String(data.Role);
      if (nextRole !== "Owner" && nextRole !== "Assistant") {
        throw new Error("Role must be Owner or Assistant.");
      }
      var previous = staff.Role;
      staff.Role = nextRole;
      if (previous !== nextRole) {
        var logRow = {
          StaffID: staff.StaffID,
          OldRole: previous,
          NewRole: nextRole,
          ChangedByStaffID: requireOwnerActor().StaffID,
          ChangedAt: nowIso(),
        };
        db.roleChangeLog = db.roleChangeLog || [];
        db.roleChangeLog.push(logRow);
        if (global.supabaseClient) {
          global.supabaseClient.from("ROLECHANGELOG").insert(logRow).then(function (res) {
            if (res && res.error) {
              console.warn("ROLECHANGELOG insert failed", res.error);
            }
          });
        }
      }
    }
    saveDb(db);
    return clone(staff);
  }

  function updateStaffRole(id, role) {
    return updateStaffMember(id, { Role: role });
  }

  function deactivateAccount(kind, id) {
    var actor = requireOwnerActor();
    var db = loadDb();
    if (kind === "Staff") {
      var staff = findById(db.staff, "StaffID", id);
      if (!staff) throw new Error("Staff member not found.");
      if (actor.StaffID && String(actor.StaffID) === String(staff.StaffID)) {
        throw new Error("You cannot deactivate your own account.");
      }
      staff.IsActive = false;
      saveDb(db);
      return { Kind: "Staff", Record: clone(staff) };
    }
    var customer = findById(db.customers, "CustomerID", id);
    if (!customer) throw new Error("Customer not found.");
    if (hasUpcomingAppointments(db, id)) {
      throw new Error("Cannot deactivate a client who has upcoming appointments.");
    }
    customer.IsActive = false;
    saveDb(db);
    return { Kind: "Customer", Record: clone(customer) };
  }

  function reactivateAccount(kind, id) {
    if (kind === "Staff") requireOwnerActor();
    var db = loadDb();
    if (kind === "Staff") {
      var staff = findById(db.staff, "StaffID", id);
      if (!staff) throw new Error("Staff member not found.");
      if (staff.IsActive !== false) return { Kind: "Staff", Record: clone(staff) };
      staff.IsActive = true;
      saveDb(db);
      return { Kind: "Staff", Record: clone(staff) };
    }
    var customer = findById(db.customers, "CustomerID", id);
    if (!customer) throw new Error("Customer not found.");
    if (customer.IsActive !== false) return { Kind: "Customer", Record: clone(customer) };
    customer.IsActive = true;
    saveDb(db);
    return { Kind: "Customer", Record: clone(customer) };
  }

  function updateOwnProfile(data) {
    data = data || {};
    var auth = global.RootzAuth;
    var user = auth && typeof auth.getCurrentUser === "function" ? auth.getCurrentUser() : null;
    if (!user) throw new Error("Sign in to update your details.");
    var fields = {
      FirstName: data.FirstName,
      LastName: data.LastName,
      Phone: data.Phone,
      Email: data.Email,
    };
    if (user.Role === "Client") {
      if (!user.CustomerID) throw new Error("Your account is not linked to a client profile.");
      return updateCustomer(user.CustomerID, fields);
    }
    if (!user.StaffID) throw new Error("Your account is not linked to a staff profile.");
    return updateStaffMember(user.StaffID, fields);
  }

  async function getStaff() {
    return clone(loadDb().staff);
  }

  async function getServices() {
    return clone(loadDb().services);
  }

  /* ------------------------------------------------------------------ */
  /* Appointments                                                        */
  /* ------------------------------------------------------------------ */

  function requireStaff(db, staffId) {
    var staff = findById(db.staff, "StaffID", staffId);
    if (!staff) throw new Error("Staff member not found.");
    if (!staff.IsActive) throw new Error("Staff member is not active.");
    return staff;
  }

  function requireCustomer(db, customerId) {
    var customer = findById(db.customers, "CustomerID", customerId);
    if (!customer) throw new Error("Customer not found.");
    if (customer.IsActive === false) throw new Error("This client account is deactivated.");
    return customer;
  }

  function requireService(db, serviceId) {
    var service = findById(db.services, "ServiceID", serviceId);
    if (!service) throw new Error("Service not found.");
    if (!service.IsActive) throw new Error("Service is not active.");
    return service;
  }

  function findConflicts(db, staffId, date, time, duration, excludeAppointmentId) {
    var conflicts = [];
    for (var i = 0; i < db.appointments.length; i++) {
      var a = db.appointments[i];
      if (a.StaffID !== staffId) continue;
      if (excludeAppointmentId && a.AppointmentID === excludeAppointmentId) continue;
      if (!isActiveAppointment(a)) continue;
      if (slotsOverlap(date, time, duration, a.AppointmentDate, a.AppointmentTime, a.Duration)) {
        conflicts.push(clone(a));
      }
    }
    return conflicts;
  }

  function minutesToTime(total) {
    var h = Math.floor(total / 60);
    var m = total % 60;
    return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
  }

  function suggestAlternativeTimes(db, staffId, date, duration, excludeAppointmentId, limit) {
    var alts = [];
    var need = Number(duration) || 0;
    var max = limit || 3;
    var step = 30;
    if (!(need > 0)) return alts;
    for (
      var t = BUSINESS_HOURS.startMinutes;
      t + need <= BUSINESS_HOURS.endMinutes && alts.length < max;
      t += step
    ) {
      var stamp = minutesToTime(t);
      if (!findConflicts(db, staffId, date, stamp, need, excludeAppointmentId).length) {
        alts.push(stamp);
      }
    }
    return alts;
  }

  function assertNoConflict(db, staffId, date, time, duration, excludeAppointmentId, offerAlternatives) {
    var conflicts = findConflicts(db, staffId, date, time, duration, excludeAppointmentId);
    if (!conflicts.length) return;
    if (offerAlternatives) {
      var alts = suggestAlternativeTimes(db, staffId, date, duration, excludeAppointmentId, 3);
      var msg =
        "This stylist is already booked at that time. Your original booking was kept.";
      if (alts.length) {
        msg += " Available alternatives: " + alts.join(", ") + ".";
      } else {
        msg += " No other free slots that day for this stylist.";
      }
      throw new Error(msg);
    }
    throw new Error("This stylist is already booked at this time.");
  }

  function customerHasAppointmentHistory(db, customerId) {
    var i;
    for (i = 0; i < (db.appointments || []).length; i++) {
      if (String(db.appointments[i].CustomerID) === String(customerId)) return true;
    }
    return false;
  }

  function recordNotification(db, data) {
    data = data || {};
    db.notifications.push({
      NotificationID: nextId(db, "NTF"),
      AppointmentID: data.AppointmentID || null,
      CustomerID: data.CustomerID,
      Type: data.Type,
      SentAt: data.SentAt || nowIso(),
      Status: data.Status || "Sent",
    });
  }

  function scheduleReminder(db, appointment) {
    var start = appointmentStart(appointment);
    var sendAt = new Date(start.getTime() - 24 * 36e5);
    recordNotification(db, {
      AppointmentID: appointment.AppointmentID,
      CustomerID: appointment.CustomerID,
      Type: "Reminder24h",
      SentAt: sendAt.toISOString(),
      Status: sendAt.getTime() <= Date.now() ? "Sent" : "Scheduled",
    });
  }

  async function maybeAutoCreateClientLogin(db, customer, appointment) {
    if (!customer) return false;
    recordNotification(db, {
      AppointmentID: appointment && appointment.AppointmentID,
      CustomerID: customer.CustomerID,
      Type: "WelcomeAccount",
      Status: "Sent",
    });
    return true;
  }

  function uniquenessFieldErrors(err) {
    var message = (err && err.message) || "Please check the form.";
    var mapped = new Error(message);
    mapped.fieldErrors = {};
    if (/phone/i.test(message)) mapped.fieldErrors.Phone = message;
    else if (/email/i.test(message)) mapped.fieldErrors.Email = message;
    else if (/first name/i.test(message)) mapped.fieldErrors.FirstName = message;
    else if (/last name/i.test(message)) mapped.fieldErrors.LastName = message;
    return mapped;
  }

  async function bookPublicFirstVisit(data) {
    data = data || {};
    var fields;
    try {
      fields = validateCustomerFields(data, true);
    } catch (valErr) {
      throw uniquenessFieldErrors(valErr);
    }
    var db = loadDb();
    try {
      assertCustomerUniqueness(db, fields.email, fields.phone, null);
      assertEmailUnused(db, fields.email, null);
    } catch (dup) {
      throw uniquenessFieldErrors(dup);
    }
    if (!data.ServiceID) throw new Error("Choose a service.");
    if (!data.StaffID) throw new Error("Choose a stylist.");
    if (!data.AppointmentDate || !data.AppointmentTime) {
      throw new Error("Choose a date and time.");
    }
    var customer = await createCustomer({
      FirstName: fields.first,
      LastName: fields.last,
      Email: fields.email,
      Phone: fields.phone,
      AuthUserID: null,
      IsActive: true,
    });
    var appointment = await createAppointment({
      CustomerID: customer.CustomerID,
      ServiceID: data.ServiceID,
      StaffID: data.StaffID,
      AppointmentDate: data.AppointmentDate,
      AppointmentTime: data.AppointmentTime,
      Duration: data.Duration,
      HairLength: data.HairLength || "",
      Notes: data.Notes || "",
      Status: "Pending",
    });
    return {
      Customer: customer,
      Appointment: appointment,
    };
  }

  function assertZeroStockProductsNotSold(db, usages) {
    usages = usages || [];
    for (var i = 0; i < usages.length; i++) {
      var usage = usages[i];
      var product = findById(db.inventory, "ProductID", usage.ProductID);
      if (!product) throw new Error("Product not found: " + usage.ProductID);
      if (!product.IsActive) throw new Error("Product is discontinued: " + product.ProductName);
      if (onHand(product) <= 0) {
        throw new Error("Zero-stock products cannot be booked or sold: " + product.ProductName);
      }
      if (onHand(product) < Number(usage.Quantity)) {
        throw new Error(
          "Insufficient stock for " + product.ProductName + ". Prompt a stock recount instead."
        );
      }
    }
  }

  async function getAppointments() {
    return scopeAppointmentsForViewer(clone(loadDb().appointments));
  }

  async function checkAppointmentConflict(staffId, date, time, duration) {
    var conflicts = findConflicts(loadDb(), staffId, date, time, duration, null);
    return {
      hasConflict: conflicts.length > 0,
      conflicts: conflicts,
    };
  }

  async function createAppointment(data) {
    data = data || {};
    var db = loadDb();
    if (viewerCustomerId()) data.CustomerID = viewerCustomerId();

    var customer = requireCustomer(db, data.CustomerID);
    var staff = requireStaff(db, data.StaffID);
    var service;
    try {
      service = requireService(db, data.ServiceID);
      data.ServiceID = rowField(service, "ServiceID");
    } catch (err) {
      console.error("createAppointment ServiceID lookup failed", {
        ServiceID: data.ServiceID,
        message: err && err.message,
        error: err,
      });
      throw err;
    }
    data.CustomerID = rowField(customer, "CustomerID");
    data.StaffID = rowField(staff, "StaffID");
    var duration = data.Duration != null ? Number(data.Duration) : service.Duration;
    if (!data.AppointmentDate || !data.AppointmentTime) {
      throw new Error("Appointment date and time are required.");
    }
    if (duration <= 0) throw new Error("Duration must be greater than zero.");

    assertNoConflict(db, data.StaffID, data.AppointmentDate, data.AppointmentTime, duration, null);

    var hairLength = "";
    var notes = "";
    try {
      hairLength = data.HairLength || "";
      notes = data.Notes || "";
    } catch (err) {
      console.error("createAppointment HairLength/Notes failed", err);
    }

    var appointment = {
      AppointmentID: nextId(db, "APT"),
      CustomerID: data.CustomerID,
      StaffID: data.StaffID,
      ServiceID: data.ServiceID,
      AppointmentDate: data.AppointmentDate,
      AppointmentTime: data.AppointmentTime,
      Duration: duration,
      HairLength: hairLength,
      Status: data.Status || "Pending",
      IsWedding: !!data.IsWedding,
      Notes: notes,
      CreatedAt: nowIso(),
    };

    if (appointment.Status === "Completed") {
      throw new Error("The appointment must be confirmed before the service can be completed.");
    }

    var isFirstBooking = !customerHasAppointmentHistory(db, data.CustomerID);
    db.appointments.push(appointment);
    scheduleReminder(db, appointment);
    var firstAccountCreated = false;
    if (isFirstBooking) {
      firstAccountCreated = await maybeAutoCreateClientLogin(db, customer, appointment);
    }
    saveDb(db);
    var created = clone(appointment);
    created.FirstClientAccountCreated = firstAccountCreated;
    return created;
  }

  function productUnitPrice(product) {
    return Number(product.UnitPrice);
  }

  function inventoryLineProductId(line) {
    var id = rowField(line, "ProductID");
    if (id == null || id === "") id = rowField(line, "InventoryID");
    return id;
  }

  function isWeddingDepositTransaction(db, txn) {
    if (!txn || txn.AppointmentID == null || txn.AppointmentID === "") return false;
    var i;
    for (i = 0; i < (db.weddingBookings || []).length; i++) {
      var wb = db.weddingBookings[i];
      if (String(wb.AppointmentID) !== String(txn.AppointmentID)) continue;
      return Number(txn.Amount) === Number(wb.DepositAmount);
    }
    return false;
  }

  function isLoyaltyRedemptionTxn(txn) {
    return String((txn && txn.PaymentMethod) || "").toLowerCase() === "loyalty";
  }

  function findAppointmentSaleTransaction(db, appointmentId) {
    var found = null;
    for (var i = 0; i < db.transactions.length; i++) {
      var txn = db.transactions[i];
      if (String(txn.AppointmentID) !== String(appointmentId)) continue;
      if (isLoyaltyRedemptionTxn(txn)) continue;
      if (isRefundLookalike(txn)) continue;
      if (isStockPurchaseTxn(txn)) continue;
      found = txn;
      break;
    }
    return found;
  }

  function inventoryLinesForAppointment(db, appointmentId) {
    var txnIds = {};
    var i;
    for (i = 0; i < db.transactions.length; i++) {
      if (String(db.transactions[i].AppointmentID) === String(appointmentId)) {
        txnIds[String(db.transactions[i].TransactionID)] = db.transactions[i];
      }
    }
    var lines = [];
    for (i = 0; i < db.inventoryTransactions.length; i++) {
      var line = db.inventoryTransactions[i];
      var txn = txnIds[String(line.TransactionID)];
      if (!txn) continue;
      var productId = inventoryLineProductId(line);
      var product = findById(db.inventory, "ProductID", productId);
      lines.push({
        ProductID: productId,
        InventoryID: productId,
        TransactionID: line.TransactionID,
        AppointmentID: appointmentId,
        CustomerID: txn.CustomerID,
        Quantity: line.Quantity,
        UnitPrice: line.UnitPrice,
        ProductName: product ? product.ProductName : productId,
      });
    }
    return lines;
  }

  function recordProductUsageInternal(db, appointmentId, usages) {
    try {
    var appointment = findById(db.appointments, "AppointmentID", appointmentId);
    if (!appointment) throw new Error("Appointment not found.");
    assertClientOwnsAppointment(appointment);

    var items = [];
    var i;
    for (i = 0; i < (usages || []).length; i++) {
      var raw = usages[i] || {};
      var productId = raw.InventoryID || raw.ProductID;
      var qty = Number(raw.Quantity);
      if (!productId || !(qty > 0)) continue;
      items.push({ ProductID: productId, InventoryID: productId, Quantity: qty });
    }
    if (!items.length) {
      return { Transaction: findAppointmentSaleTransaction(db, appointmentId), InventoryTransactions: [] };
    }

    assertZeroStockProductsNotSold(db, items);

    var txn = findAppointmentSaleTransaction(db, appointmentId);
    if (!txn) {
      txn = {
        TransactionID: nextId(db, "TXN"),
        AppointmentID: rowField(appointment, "AppointmentID"),
        CustomerID: rowField(appointment, "CustomerID"),
        TransactionDate: nowIso().slice(0, 10),
        Amount: 0,
        AmountPaid: 0,
        PaymentMethod: "Card",
        PaymentStatus: "Unpaid",
        TaxAmount: 0,
        DiscountAmount: 0,
      };
      db.transactions.push(txn);
    }

    var created = [];
    for (i = 0; i < items.length; i++) {
      var product = findById(db.inventory, "ProductID", items[i].ProductID);
      if (!product) throw new Error("Product not found.");
      var unitPrice = productUnitPrice(product);
      var invRow = {
        ProductID: rowField(product, "ProductID") || items[i].ProductID,
        TransactionID: txn.TransactionID,
        UnitPrice: unitPrice,
        Quantity: items[i].Quantity,
      };
      db.inventoryTransactions.push(invRow);
      deductStockInternal(db, items[i].ProductID, items[i].Quantity, null);
      txn.Amount = Number(txn.Amount || 0) + unitPrice * items[i].Quantity;
      txn.TaxAmount = vatInclusive(txn.Amount);
      if (txn.PaymentStatus === "Paid" && Number(txn.AmountPaid || 0) < Number(txn.Amount)) {
        txn.PaymentStatus = "Partial";
      }
      created.push(clone(invRow));
    }

    return { Transaction: clone(txn), InventoryTransactions: created };
    } catch (err) {
      console.error("INVENTORYTRANSACTION / recordProductUsageInternal failed", {
        appointmentId: appointmentId,
        usages: usages,
        message: err && err.message,
        stack: err && err.stack,
        error: err,
      });
      throw err;
    }
  }

  async function getAppointmentProductUsages(appointmentId) {
    return clone(inventoryLinesForAppointment(loadDb(), appointmentId));
  }

  async function getInventoryTransactions() {
    return clone(loadDb().inventoryTransactions);
  }

  async function recordAppointmentProductUsage(appointmentId, usages) {
    var db = loadDb();
    var result = recordProductUsageInternal(db, appointmentId, usages);
    saveDb(db);
    return result;
  }

  function maybeAwardLoyalty(db, appointment) {
    if (appointment.Status !== "Completed") return;
    var customer = findById(db.customers, "CustomerID", appointment.CustomerID);
    if (!customer) return;
    for (var i = 0; i < db.transactions.length; i++) {
      var txn = db.transactions[i];
      if (String(txn.AppointmentID) !== String(appointment.AppointmentID)) continue;
    if (isLoyaltyRedemptionTxn(txn)) continue;
    if (isRefundLookalike(txn)) continue;
    if (isStockPurchaseTxn(txn)) continue;
    if (txn.PaymentStatus !== "Paid") continue;
      var pts = loyaltyFromPaid(txn.AmountPaid);
      customer.LoyaltyPoints = (customer.LoyaltyPoints || 0) + pts;
    }
  }

  async function updateAppointment(id, data) {
    data = data || {};
    var db = loadDb();
    var appointment = findById(db.appointments, "AppointmentID", id);
    if (!appointment) throw new Error("Appointment not found.");
    assertClientOwnsAppointment(appointment);

    var prevStatus = appointment.Status;
    var nextStaff = data.StaffID != null ? data.StaffID : appointment.StaffID;
    var nextDate = data.AppointmentDate != null ? data.AppointmentDate : appointment.AppointmentDate;
    var nextTime = data.AppointmentTime != null ? data.AppointmentTime : appointment.AppointmentTime;
    var nextDuration =
      data.Duration != null ? Number(data.Duration) : appointment.Duration;
    var nextStatus = data.Status != null ? data.Status : appointment.Status;

    if (data.StaffID) requireStaff(db, nextStaff);
    if (data.CustomerID) requireCustomer(db, data.CustomerID);
    if (data.ServiceID) {
      var service = requireService(db, data.ServiceID);
      if (data.Duration == null && data.ServiceID !== appointment.ServiceID) {
        nextDuration = service.Duration;
      }
    }

    var slotChanged =
      nextStaff !== appointment.StaffID ||
      nextDate !== appointment.AppointmentDate ||
      nextTime !== appointment.AppointmentTime ||
      nextDuration !== appointment.Duration;

    if (slotChanged && isActiveAppointment({ Status: nextStatus })) {
      assertNoConflict(db, nextStaff, nextDate, nextTime, nextDuration, id, true);
    }

    if (nextStatus !== prevStatus) {
      if (nextStatus === "Confirmed" && prevStatus !== "Pending") {
        throw new Error("Only pending appointments can be confirmed.");
      }
      if (nextStatus === "Completed") {
        if (prevStatus !== "Confirmed") {
          throw new Error("Confirm the appointment first.");
        }
      }
      if (nextStatus === "No-show") {
        if (prevStatus !== "Confirmed") {
          throw new Error("Only confirmed appointments can be marked as no-show.");
        }
        var noShowDate = String(nextDate || "").slice(0, 10);
        var today = localDateYmd();
        if (noShowDate > today) {
          throw new Error("No-show can only be used on or after the appointment date.");
        }
      }
    }

    if (data.CustomerID !== undefined) appointment.CustomerID = data.CustomerID;
    if (data.StaffID !== undefined) appointment.StaffID = nextStaff;
    if (data.ServiceID !== undefined) appointment.ServiceID = data.ServiceID;
    if (data.AppointmentDate !== undefined) appointment.AppointmentDate = nextDate;
    if (data.AppointmentTime !== undefined) appointment.AppointmentTime = nextTime;
    appointment.Duration = nextDuration;
    if (data.IsWedding !== undefined) appointment.IsWedding = !!data.IsWedding;
    if (data.Notes !== undefined) appointment.Notes = data.Notes;
    if (data.HairLength !== undefined) appointment.HairLength = data.HairLength;
    appointment.Status = nextStatus;

    if (data.ProductUsages && data.ProductUsages.length) {
      recordProductUsageInternal(db, appointment.AppointmentID, data.ProductUsages);
    }

    if (nextStatus === "Confirmed" && prevStatus !== "Confirmed") {
      recordNotification(db, {
        AppointmentID: appointment.AppointmentID,
        CustomerID: appointment.CustomerID,
        Type: "Confirmation",
        Status: "Sent",
      });
    }

    if (nextStatus === "Completed" && prevStatus !== "Completed") {
      maybeAwardLoyalty(db, appointment);
    }

    if (slotChanged) {
      scheduleReminder(db, appointment);
    }

    saveDb(db);
    return clone(appointment);
  }

  async function cancelAppointment(id, reason) {
    var db = loadDb();
    var appointment = findById(db.appointments, "AppointmentID", id);
    if (!appointment) throw new Error("Appointment not found.");
    assertClientOwnsAppointment(appointment);
    if (appointment.Status === "Cancelled") {
      throw new Error("Appointment is already cancelled.");
    }
    if (appointment.Status === "Completed") {
      throw new Error("Completed appointments cannot be cancelled.");
    }

    var hoursUntil = hoursUntilAppointment(appointment);
    var late = hoursUntil < CANCELLATION_NOTICE_HOURS;
    appointment.Status = "Cancelled";
    var extraNotes = [];
    if (reason) extraNotes.push("Cancellation: " + reason);
    if (late) {
      extraNotes.push(
        "Cancelled with less than 12 hours notice — R" +
          CANCELLATION_FEE_ZAR +
          " fee flagged."
      );
    }
    if (extraNotes.length) {
      appointment.Notes = (appointment.Notes ? appointment.Notes + " " : "") + extraNotes.join(" ");
    }

    saveDb(db);
    return clone(appointment);
  }

  /* ------------------------------------------------------------------ */
  /* Inventory                                                           */
  /* ------------------------------------------------------------------ */

  function onHand(product) {
    return Number(product.StockLevel);
  }

  function syncQuantityFields(product) {
    product.StockLevel = Number(product.StockLevel);
  }

  function deductStockInternal(db, productId, qty, transactionId) {
    qty = Number(qty);
    if (!qty || qty <= 0) {
      throw new Error("Quantity to deduct must be greater than zero.");
    }
    var product = findById(db.inventory, "ProductID", productId);
    if (!product) throw new Error("Product not found.");
    if (onHand(product) - qty < 0) {
      throw new Error(
        "Cannot deduct stock below zero for " +
          product.ProductName +
          ". Prompt a stock recount instead."
      );
    }
    product.StockLevel = onHand(product) - qty;
    syncQuantityFields(product);
    if (transactionId) {
      db.inventoryTransactions.push({
        ProductID: productId,
        TransactionID: transactionId,
        UnitPrice: productUnitPrice(product),
        Quantity: qty,
      });
    }
    return product;
  }

  async function getInventory() {
    return clone(loadDb().inventory);
  }

  async function deductStock(productId, qty) {
    var db = loadDb();
    var product = deductStockInternal(db, productId, qty, null);
    saveDb(db);
    return clone(product);
  }

  async function restockProduct(productId, data) {
    if (data == null || typeof data === "number" || typeof data === "string") {
      data = { Quantity: data };
    }
    data = data || {};
    var qty = Number(data.Quantity);
    if (!qty || qty <= 0) {
      throw new Error("Restock quantity must be greater than zero.");
    }
    var unitCost = Number(data.UnitCost);
    if (data.UnitCost == null || data.UnitCost === "" || isNaN(unitCost) || unitCost < 0) {
      throw new Error("Unit cost is required and cannot be negative.");
    }
    var purchaseDate = String(data.PurchaseDate || localDateYmd()).slice(0, 10);
    if (!purchaseDate) throw new Error("Purchase date is required.");
    var totalCost = qty * unitCost;

    var db = loadDb();
    var product = findById(db.inventory, "ProductID", productId);
    if (!product) throw new Error("Product not found.");

    var txn = {
      TransactionID: nextId(db, "TXN"),
      CustomerID: null,
      AppointmentID: null,
      TransactionDate: purchaseDate,
      Amount: totalCost,
      AmountPaid: totalCost,
      PaymentMethod: "Stock Purchase",
      PaymentStatus: "Paid",
      TaxAmount: 0,
      DiscountAmount: 0,
    };
    db.transactions.push(txn);
    db.inventoryTransactions.push({
      TransactionID: txn.TransactionID,
      ProductID: product.ProductID,
      UnitPrice: unitCost,
      Quantity: qty,
    });
    product.StockLevel = onHand(product) + qty;
    syncQuantityFields(product);
    saveDb(db);
    return {
      product: clone(product),
      Transaction: clone(txn),
      Quantity: qty,
      UnitCost: unitCost,
      TotalCost: totalCost,
      PurchaseDate: purchaseDate,
    };
  }

  function isStockPurchaseTransaction(txn) {
    if (!txn) return false;
    if (txn.CustomerID != null && txn.CustomerID !== "") return false;
    if (txn.AppointmentID != null && txn.AppointmentID !== "") return false;
    return true;
  }

  async function getProductPurchaseHistory(productId) {
    var db = loadDb();
    var txns = {};
    (db.transactions || []).forEach(function (txn) {
      txns[String(txn.TransactionID)] = txn;
    });
    var rows = [];
    (db.inventoryTransactions || []).forEach(function (line) {
      if (String(inventoryLineProductId(line)) !== String(productId)) return;
      var txn = txns[String(line.TransactionID)];
      if (!isStockPurchaseTransaction(txn)) return;
      var quantity = Number(line.Quantity);
      var unitCost = Number(line.UnitPrice);
      rows.push({
        PurchaseDate: txn.TransactionDate,
        Quantity: quantity,
        UnitCost: unitCost,
        TotalCost: quantity * unitCost,
        TransactionID: txn.TransactionID,
      });
    });
    rows.sort(function (a, b) {
      return String(b.PurchaseDate || "").localeCompare(String(a.PurchaseDate || ""));
    });
    return rows;
  }

  async function checkLowStock() {
    var items = loadDb().inventory;
    var low = [];
    for (var i = 0; i < items.length; i++) {
      if (!items[i].IsActive) continue;
      if (onHand(items[i]) < Number(items[i].MinStockLevel)) low.push(clone(items[i]));
    }
    return low;
  }

  var PRODUCT_CATEGORIES = {
    "Hair Care": true,
    Colour: true,
    Treatment: true,
    Equipment: true,
    Retail: true,
  };

  function normalizeSupplier(value) {
    return String(value || "").trim();
  }

  function productDuplicateKey(name, supplier) {
    return String(name || "").trim().toLowerCase() + "|" + normalizeSupplier(supplier).toLowerCase();
  }

  async function createProduct(data) {
    data = data || {};
    var name = String(data.ProductName || "").trim();
    var category = String(data.Category || "").trim();
    var supplier = normalizeSupplier(data.Supplier);
    if (!name) throw new Error("Product name is required.");
    if (!category) throw new Error("Category is required.");
    if (category === "Haircare") category = "Hair Care";
    if (!PRODUCT_CATEGORIES[category]) throw new Error("Choose a valid category.");

    var stock = data.StockLevel != null ? Number(data.StockLevel) : data.Quantity != null ? Number(data.Quantity) : 0;
    var min = data.MinStockLevel != null ? Number(data.MinStockLevel) : 0;
    var unitPrice = Number(data.UnitPrice);
    var unitCost = data.UnitCost != null && data.UnitCost !== "" ? Number(data.UnitCost) : 0;
    if (stock < 0) throw new Error("Opening stock cannot be negative.");
    if (min < 0) throw new Error("Reorder threshold cannot be negative.");
    if (!(unitPrice >= 0)) throw new Error("Unit price is required.");
    if (isNaN(unitCost) || unitCost < 0) throw new Error("Unit cost cannot be negative.");

    var db = loadDb();
    var dupKey = productDuplicateKey(name, supplier);
    for (var i = 0; i < db.inventory.length; i++) {
      if (productDuplicateKey(db.inventory[i].ProductName, db.inventory[i].Supplier) === dupKey) {
        throw new Error("A product with this name and supplier already exists.");
      }
    }

    var product = {
      ProductID: nextId(db, "PROD"),
      ProductName: name,
      Category: category,
      Supplier: supplier,
      StockLevel: stock,
      MinStockLevel: min,
      UnitPrice: unitPrice,
      UnitCost: unitCost,
      IsActive: true,
    };
    db.inventory.push(product);
    saveDb(db);
    return clone(product);
  }

  function productLinkedToActiveAppointments(db, productId) {
    var i;
    var activeAppts = {};
    for (i = 0; i < db.appointments.length; i++) {
      if (ACTIVE_APPT_STATUSES[db.appointments[i].Status]) {
        activeAppts[String(db.appointments[i].AppointmentID)] = true;
      }
    }
    var linkedTxns = {};
    for (i = 0; i < db.transactions.length; i++) {
      var txn = db.transactions[i];
      if (txn.AppointmentID && activeAppts[String(txn.AppointmentID)]) {
        linkedTxns[String(txn.TransactionID)] = true;
      }
    }
    for (i = 0; i < db.inventoryTransactions.length; i++) {
      var line = db.inventoryTransactions[i];
      if (
        linkedTxns[String(line.TransactionID)] &&
        String(inventoryLineProductId(line)) === String(productId)
      ) {
        return true;
      }
    }
    return false;
  }

  async function updateProduct(id, data) {
    try {
    data = data || {};
    var db = loadDb();
    var product = findById(db.inventory, "ProductID", id);
    if (!product) throw new Error("Product not found.");

    var name = data.ProductName != null ? String(data.ProductName).trim() : product.ProductName;
    var category = data.Category != null ? String(data.Category).trim() : product.Category;
    var supplier = data.Supplier != null ? normalizeSupplier(data.Supplier) : normalizeSupplier(product.Supplier);
    if (!name) throw new Error("Product name is required.");
    if (!category) throw new Error("Category is required.");
    if (category === "Haircare") category = "Hair Care";
    if (!PRODUCT_CATEGORIES[category]) throw new Error("Choose a valid category.");

    var dupKey = productDuplicateKey(name, supplier);
    for (var i = 0; i < db.inventory.length; i++) {
      var existing = db.inventory[i];
      if (String(existing.ProductID) === String(id)) continue;
      if (productDuplicateKey(existing.ProductName, existing.Supplier) === dupKey) {
        throw new Error("A product with this name and supplier already exists.");
      }
    }

    product.ProductName = name;
    product.Category = category;
    product.Supplier = supplier;
    if (data.MinStockLevel != null) {
      var min = Number(data.MinStockLevel);
      if (min < 0) throw new Error("Reorder threshold cannot be negative.");
      product.MinStockLevel = min;
    }
    if (data.StockLevel != null || data.Quantity != null) {
      var qty = data.StockLevel != null ? Number(data.StockLevel) : Number(data.Quantity);
      if (qty < 0) throw new Error("Quantity cannot be negative.");
      product.StockLevel = qty;
    }
    if (data.UnitPrice != null) product.UnitPrice = Number(data.UnitPrice);
    if (data.UnitCost != null && data.UnitCost !== "") {
      var cost = Number(data.UnitCost);
      if (isNaN(cost) || cost < 0) throw new Error("Unit cost cannot be negative.");
      product.UnitCost = cost;
    }
    if (data.IsActive != null) product.IsActive = !!data.IsActive;
    saveDb(db);
    return clone(product);
    } catch (err) {
      console.error("updateProduct failed", {
        table: T.Inventory,
        pk: "ProductID",
        id: id,
        columns: SCHEMA_COLUMNS[T.Inventory],
        payloadKeys: data ? Object.keys(data) : [],
        message: err && err.message,
        stack: err && err.stack,
        error: err,
      });
      throw err;
    }
  }

  async function discontinueProduct(id) {
    try {
    var db = loadDb();
    var product = findById(db.inventory, "ProductID", id);
    if (!product) throw new Error("Product not found.");
    if (productLinkedToActiveAppointments(db, id)) {
      throw new Error("Cannot discontinue a product that is linked to active appointments.");
    }
    product.IsActive = false;
    saveDb(db);
    return clone(product);
    } catch (err) {
      console.error("discontinueProduct failed", {
        table: T.Inventory,
        pk: "ProductID",
        column: "IsActive",
        id: id,
        columns: SCHEMA_COLUMNS[T.Inventory],
        message: err && err.message,
        stack: err && err.stack,
        error: err,
      });
      throw err;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Wedding bookings                                                    */
  /* ------------------------------------------------------------------ */

  function weddingSessionNote(weddingDate, index, total) {
    return "Wedding session " + index + "/" + total + " | WeddingDate=" + weddingDate;
  }

  function weddingSessionAppointments(db, booking) {
    var primary = findById(db.appointments, "AppointmentID", booking.AppointmentID);
    var customerId = primary ? rowField(primary, "CustomerID") : null;
    var date = booking.WeddingDate;
    var out = [];
    var seen = {};
    var i;
    for (i = 0; i < (db.appointments || []).length; i++) {
      var a = db.appointments[i];
      if (!a.IsWedding) continue;
      var id = String(a.AppointmentID);
      var match = String(a.AppointmentID) === String(booking.AppointmentID);
      if (!match && customerId && String(a.CustomerID) === String(customerId)) {
        if (String(a.AppointmentDate) === String(date)) match = true;
        else if (a.Notes && String(a.Notes).indexOf("WeddingDate=" + date) !== -1) match = true;
      }
      if (match && !seen[id]) {
        seen[id] = true;
        out.push(a);
      }
    }
    out.sort(function (left, right) {
      return String(left.AppointmentDate + " " + left.AppointmentTime).localeCompare(
        String(right.AppointmentDate + " " + right.AppointmentTime)
      );
    });
    return out;
  }

  function findDepositTransaction(db, booking) {
    return findAppointmentSaleTransaction(db, booking.AppointmentID);
  }

  function findWeddingRefundTransaction(db, booking) {
    var i;
    for (i = 0; i < (db.transactions || []).length; i++) {
      var txn = db.transactions[i];
      if (String(txn.AppointmentID) !== String(booking.AppointmentID)) continue;
      if (Number(txn.DiscountAmount) === Number(booking.DepositAmount) && Number(txn.Amount) === Number(booking.DepositAmount)) {
        return txn;
      }
    }
    return null;
  }

  function weddingProductLines(db, booking) {
    var appts = weddingSessionAppointments(db, booking);
    var apptIds = {};
    var i;
    for (i = 0; i < appts.length; i++) apptIds[String(appts[i].AppointmentID)] = true;
    var txnIds = {};
    for (i = 0; i < (db.transactions || []).length; i++) {
      var txn = db.transactions[i];
      if (!apptIds[String(txn.AppointmentID)]) continue;
      if (Number(txn.DiscountAmount || 0) === Number(booking.DepositAmount) && Number(txn.Amount) === Number(booking.DepositAmount)) {
        continue;
      }
      txnIds[String(txn.TransactionID)] = true;
    }
    var lines = [];
    for (i = 0; i < (db.inventoryTransactions || []).length; i++) {
      var line = db.inventoryTransactions[i];
      if (!txnIds[String(line.TransactionID)]) continue;
      var productId = inventoryLineProductId(line);
      var product = findById(db.inventory, "ProductID", productId);
      lines.push({
        ProductID: productId,
        TransactionID: line.TransactionID,
        Quantity: Number(line.Quantity),
        UnitPrice: Number(line.UnitPrice),
        ProductName: product ? product.ProductName : productId,
        LineTotal: Number(line.UnitPrice) * Number(line.Quantity),
      });
    }
    return lines;
  }

  function weddingTotalFromDb(db, booking) {
    var appts = weddingSessionAppointments(db, booking);
    var servicesTotal = 0;
    var i;
    for (i = 0; i < appts.length; i++) {
      var svc = findById(db.services, "ServiceID", appts[i].ServiceID);
      if (svc) servicesTotal += Number(svc.Price);
    }
    var lines = weddingProductLines(db, booking);
    var productsTotal = 0;
    for (i = 0; i < lines.length; i++) productsTotal += lines[i].LineTotal;
    return {
      Total: servicesTotal + productsTotal,
      ServicesTotal: servicesTotal,
      ProductsTotal: productsTotal,
      SessionCount: appts.length,
      ProductLines: lines,
      Appointments: appts.map(function (row) {
        return clone(row);
      }),
    };
  }

  async function calculateWeddingTotal(bookingId) {
    var db = loadDb();
    var booking = findById(db.weddingBookings, "WeddingBookingID", bookingId);
    if (!booking) throw new Error("Wedding booking not found.");
    return weddingTotalFromDb(db, booking);
  }

  function refundSaleInternal(db, original, refundPaymentMethod, refundAmount) {
    if (!original) throw new Error("Transaction not found.");
    if (isLoyaltyRedemptionTxn(original) || isStockPurchaseTxn(original) || isRefundLookalike(original)) {
      throw new Error("This payment cannot be refunded.");
    }
    var originalMethod = String(original.PaymentMethod || "").trim();
    var attempted = String(refundPaymentMethod || "").trim();
    if (!attempted) throw new Error("Choose a refund payment method.");
    if (originalMethod.toLowerCase() !== attempted.toLowerCase()) {
      throw new Error(
        "Refunds must go back to the original payment method (" + originalMethod + ")."
      );
    }
    var paid = Number(original.AmountPaid || 0);
    var amt = refundAmount == null || refundAmount === "" ? paid : Number(refundAmount);
    if (!(amt > 0)) throw new Error("Enter a refund amount.");
    if (amt > paid + 0.001) throw new Error("Refund cannot exceed the amount already paid.");
    var refund = {
      TransactionID: nextId(db, "TXN"),
      AppointmentID: original.AppointmentID || null,
      CustomerID: original.CustomerID,
      TransactionDate: nowIso().slice(0, 10),
      Amount: moneyRound(amt),
      AmountPaid: 0,
      PaymentMethod: originalMethod,
      PaymentStatus: "Unpaid",
      TaxAmount: 0,
      DiscountAmount: moneyRound(amt),
    };
    db.transactions.push(refund);
    original.AmountPaid = moneyRound(paid - amt);
    original.PaymentStatus = paymentStatusFrom(original.Amount, original.AmountPaid);
    return { Original: original, Refund: refund };
  }

  async function refundWeddingDeposit(bookingId, refundPaymentMethod) {
    var db = loadDb();
    var booking = findById(db.weddingBookings, "WeddingBookingID", bookingId);
    if (!booking) throw new Error("Wedding booking not found.");
    var depositTxn = findDepositTransaction(db, booking);
    if (!depositTxn) throw new Error("No deposit payment was found for this booking.");
    if (findWeddingRefundTransaction(db, booking) || Number(depositTxn.AmountPaid || 0) <= 0) {
      throw new Error("This deposit has already been refunded.");
    }
    var result = refundSaleInternal(
      db,
      depositTxn,
      refundPaymentMethod,
      Number(booking.DepositAmount)
    );
    saveDb(db);
    return {
      Booking: clone(booking),
      Deposit: clone(result.Original),
      Refund: clone(result.Refund),
    };
  }

  async function getWeddingBookings() {
    return clone(loadDb().weddingBookings);
  }

  async function createWeddingBooking(data) {
    data = data || {};
    var db = loadDb();
    var customer = requireCustomer(db, data.CustomerID);
    if (!data.WeddingDate) throw new Error("Wedding date is required.");
    var deposit = Number(data.DepositAmount);
    if (!(deposit > 0)) throw new Error("Deposit amount must be greater than zero.");

    var sessionList = Array.isArray(data.Sessions) && data.Sessions.length ? data.Sessions : null;
    if (!sessionList) {
      if (!data.ServiceID) throw new Error("A service is required for each session.");
      sessionList = [
        {
          ServiceID: data.ServiceID,
          StaffID: data.StaffID,
          AppointmentDate: data.AppointmentDate || data.WeddingDate,
          AppointmentTime: data.AppointmentTime || "10:00",
        },
      ];
    }

    var sessions = sessionList.length;
    var createdAppointments = [];
    var isFirstBooking = !customerHasAppointmentHistory(db, customer.CustomerID);
    var i;
    for (i = 0; i < sessions; i++) {
      var slot = sessionList[i] || {};
      if (!slot.ServiceID) throw new Error("Select a service for session " + (i + 1) + ".");
      if (!slot.StaffID) throw new Error("Select a stylist for session " + (i + 1) + ".");
      var service = requireService(db, slot.ServiceID);
      requireStaff(db, slot.StaffID);
      var apptDate = slot.AppointmentDate || data.WeddingDate;
      var apptTime = slot.AppointmentTime || "10:00";
      assertNoConflict(db, slot.StaffID, apptDate, apptTime, service.Duration, null);
      var appointment = {
        AppointmentID: nextId(db, "APT"),
        CustomerID: customer.CustomerID,
        StaffID: slot.StaffID,
        ServiceID: slot.ServiceID,
        AppointmentDate: apptDate,
        AppointmentTime: apptTime,
        Duration: service.Duration,
        HairLength: data.HairLength || "",
        Status: "Pending",
        IsWedding: true,
        Notes: weddingSessionNote(data.WeddingDate, i + 1, sessions),
        CreatedAt: nowIso(),
      };
      db.appointments.push(appointment);
      scheduleReminder(db, appointment);
      createdAppointments.push(appointment);
    }

    var primary = createdAppointments[0];
    var paymentMethod = assertSalePaymentMethod(data.PaymentMethod || "Card");
    var txn = {
      TransactionID: nextId(db, "TXN"),
      AppointmentID: primary.AppointmentID,
      CustomerID: customer.CustomerID,
      TransactionDate: nowIso().slice(0, 10),
      Amount: deposit,
      AmountPaid: deposit,
      PaymentMethod: paymentMethod,
      PaymentStatus: "Partial",
      TaxAmount: vatInclusive(deposit),
      DiscountAmount: 0,
    };
    db.transactions.push(txn);

    var booking = {
      WeddingBookingID: nextId(db, "WB"),
      AppointmentID: primary.AppointmentID,
      WeddingDate: data.WeddingDate,
      NumberOfSessions: sessions,
      DepositAmount: deposit,
      WeddingStatus: data.WeddingStatus || "Pending",
    };
    db.weddingBookings.push(booking);

    var usages = data.ProductUsages || [];
    if ((!usages || !usages.length) && data.ProductIDs && data.ProductIDs.length) {
      usages = data.ProductIDs.map(function (id) {
        return { ProductID: id, Quantity: 1 };
      });
    }
    if (usages && usages.length) {
      recordProductUsageInternal(db, primary.AppointmentID, usages);
    }

    if (isFirstBooking && createdAppointments[0]) {
      await maybeAutoCreateClientLogin(db, customer, createdAppointments[0]);
    }

    var summary = weddingTotalFromDb(db, booking);
    var weddingQuote = applyCheckoutTotals(summary.Total, 0);
    txn.Amount = Math.max(weddingQuote.Total, deposit);
    txn.TaxAmount = weddingQuote.Tax;
    txn.PaymentStatus = paymentStatusFrom(txn.Amount, txn.AmountPaid);

    saveDb(db);
    var result = clone(booking);
    result.EstimatedTotal = weddingQuote.Total;
    result.ProductLines = summary.ProductLines;
    result.DepositPaymentMethod = paymentMethod;
    return result;
  }

  /* ------------------------------------------------------------------ */
  /* Loyalty                                                             */
  /* ------------------------------------------------------------------ */

  function loyaltyFromRecords(customerId, appointments, transactions, customer, weddingBookings) {
    var wanted = String(customerId);
    var earned = 0;
    var redeemed = 0;
    var completedIds = {};
    var i;
    var dbLite = { weddingBookings: weddingBookings || [] };
    for (i = 0; i < (appointments || []).length; i++) {
      var appt = appointments[i];
      if (String(appt.CustomerID) === wanted && appt.Status === "Completed") {
        completedIds[String(appt.AppointmentID)] = true;
      }
    }
    for (i = 0; i < (transactions || []).length; i++) {
      var txn = transactions[i];
      if (String(txn.CustomerID) !== wanted) continue;
      if (isLoyaltyRedemptionTxn(txn)) {
        redeemed += Number(txn.DiscountAmount || 0);
        continue;
      }
      if (isWeddingDepositTransaction(dbLite, txn)) continue;
      if (txn.PaymentStatus !== "Paid") continue;
      if (!txn.AppointmentID || !completedIds[String(txn.AppointmentID)]) continue;
      earned += loyaltyFromPaid(txn.AmountPaid);
    }
    var computed = Math.max(0, earned - redeemed);
    var stored = customer && customer.LoyaltyPoints != null ? Number(customer.LoyaltyPoints) : computed;
    return {
      CustomerID: customerId,
      Earned: earned,
      Redeemed: redeemed,
      Balance: earned || redeemed ? computed : stored,
    };
  }

  async function calculateLoyaltyPoints(customerId) {
    var db = loadDb();
    var customer = findById(db.customers, "CustomerID", customerId);
    if (!customer) {
      customer = (db.customers || []).filter(function (row) {
        return String(row.CustomerID) === String(customerId);
      })[0];
    }
    if (!customer) throw new Error("Customer not found.");

    var summary = loyaltyFromRecords(
      customerId,
      db.appointments,
      db.transactions,
      customer,
      db.weddingBookings
    );
    customer.LoyaltyPoints = summary.Balance;
    saveDb(db);
    return summary;
  }

  async function getClientDetails(customerId) {
    assertCanViewCustomer(customerId);
    var customer = await getCustomerById(customerId);
    if (!customer) {
      customer = (loadDb().customers || []).filter(function (row) {
        return String(row.CustomerID) === String(customerId);
      })[0];
      if (customer) customer = clone(customer);
    }
    if (!customer) throw new Error("Customer not found.");
    var appointments = (loadDb().appointments || []).filter(function (row) {
      return String(row.CustomerID) === String(customerId);
    });
    var loyalty = loyaltyFromRecords(
      customerId,
      appointments,
      loadDb().transactions || [],
      customer,
      loadDb().weddingBookings || []
    );
    return {
      customer: customer,
      appointments: clone(appointments),
      loyalty: loyalty,
    };
  }

  async function viewServiceHistory(customerId) {
    var details = await getClientDetails(customerId);
    return details.appointments;
  }

  async function redeemLoyaltyPoints(customerId, points) {
    points = Number(points);
    if (!points || points <= 0) {
      throw new Error("Points to redeem must be greater than zero.");
    }
    var db = loadDb();
    var customer = findById(db.customers, "CustomerID", customerId);
    if (!customer) throw new Error("Customer not found.");

    var summary = await calculateLoyaltyPoints(customerId);
    db = loadDb();
    customer = findById(db.customers, "CustomerID", customerId);

    if (points > customer.LoyaltyPoints) {
      throw new Error("Cannot redeem more points than the client’s loyalty balance.");
    }

    customer.LoyaltyPoints -= points;
    var txn = {
      TransactionID: nextId(db, "TXN"),
      AppointmentID: null,
      CustomerID: customerId,
      TransactionDate: nowIso().slice(0, 10),
      Amount: 0,
      AmountPaid: 0,
      PaymentMethod: "Loyalty",
      PaymentStatus: "Paid",
      TaxAmount: 0,
      DiscountAmount: points,
    };
    db.transactions.push(txn);
    saveDb(db);

    return {
      CustomerID: customerId,
      PointsRedeemed: points,
      DiscountAmount: points,
      Balance: customer.LoyaltyPoints,
      PreviousBalance: summary.Balance,
      Transaction: clone(txn),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Transactions                                                        */
  /* ------------------------------------------------------------------ */

  async function getTransactions() {
    return clone(loadDb().transactions);
  }

  async function createTransaction(data) {
    data = data || {};
    var db = loadDb();
    if (!data.CustomerID) throw new Error("CustomerID is required.");
    requireCustomer(db, data.CustomerID);

    if (data.AppointmentID) {
      var appt = findById(db.appointments, "AppointmentID", data.AppointmentID);
      if (!appt) throw new Error("Appointment not found.");
    }

    var lineItems = data.LineItems || data.InventoryItems || [];
    for (var i = 0; i < lineItems.length; i++) {
      var item = lineItems[i];
      var product = findById(db.inventory, "ProductID", item.ProductID || item.InventoryID);
      if (!product) throw new Error("Product not found.");
      if (onHand(product) <= 0) {
        throw new Error("Zero-stock products cannot be booked or sold: " + product.ProductName);
      }
      if (onHand(product) < Number(item.Quantity)) {
        throw new Error(
          "Insufficient stock for " + product.ProductName + ". Prompt a stock recount instead."
        );
      }
    }

    var amount = Number(data.Amount);
    if (!(amount >= 0)) throw new Error("Amount is required.");
    var amountPaid = data.AmountPaid != null ? Number(data.AmountPaid) : 0;
    var discount = Number(data.DiscountAmount || 0);
    var status = data.PaymentStatus || paymentStatusFrom(amount, amountPaid);

    if (data.Refund === true || data.IsRefund === true) {
      throw new Error("Refunds must use the original payment method.");
    }

    var txn = {
      TransactionID: nextId(db, "TXN"),
      AppointmentID: data.AppointmentID || null,
      CustomerID: data.CustomerID,
      TransactionDate: (data.TransactionDate || nowIso()).slice(0, 10),
      Amount: amount,
      AmountPaid: amountPaid,
      PaymentMethod: data.PaymentMethod || "Card",
      PaymentStatus: status,
      TaxAmount: data.TaxAmount != null ? Number(data.TaxAmount) : vatInclusive(amount),
      DiscountAmount: discount,
    };

    db.transactions.push(txn);

    for (var j = 0; j < lineItems.length; j++) {
      var line = lineItems[j];
      var pid = line.ProductID || line.InventoryID;
      deductStockInternal(db, pid, line.Quantity, txn.TransactionID);
    }

    if (txn.AppointmentID) {
      var linked = findById(db.appointments, "AppointmentID", txn.AppointmentID);
      if (linked) maybeAwardLoyalty(db, linked);
    }

    saveDb(db);
    return clone(txn);
  }

  function findWeddingBookingForAppointment(db, appointmentId) {
    var i;
    var j;
    for (i = 0; i < (db.weddingBookings || []).length; i++) {
      var wb = db.weddingBookings[i];
      if (String(wb.AppointmentID) === String(appointmentId)) return wb;
      var sessions = weddingSessionAppointments(db, wb);
      for (j = 0; j < sessions.length; j++) {
        if (String(sessions[j].AppointmentID) === String(appointmentId)) return wb;
      }
    }
    return null;
  }

  function parseCheckoutLineItems(db, items) {
    var products = [];
    var i;
    for (i = 0; i < (items || []).length; i++) {
      var item = items[i];
      var qty = Number(item.Quantity);
      if (!(qty > 0)) continue;
      var product = findById(db.inventory, "ProductID", item.ProductID || item.InventoryID);
      if (!product) throw new Error("Product not found.");
      var price = item.UnitPrice != null ? Number(item.UnitPrice) : productUnitPrice(product);
      products.push({
        ProductID: product.ProductID,
        ProductName: product.ProductName,
        Quantity: qty,
        UnitPrice: price,
        LineTotal: moneyRound(qty * price),
      });
    }
    return products;
  }

  function checkoutServices(db, appointment, booking) {
    var list = [];
    function add(appt) {
      if (!appt) return;
      var service = findById(db.services, "ServiceID", appt.ServiceID);
      list.push({
        AppointmentID: appt.AppointmentID,
        ServiceID: appt.ServiceID,
        ServiceName: service ? service.ServiceName : String(appt.ServiceID),
        Price: service ? Number(service.Price) : 0,
      });
    }
    if (booking) {
      weddingSessionAppointments(db, booking).forEach(add);
    } else if (appointment) {
      add(appointment);
    }
    return list;
  }

  function productsFromTransaction(db, transactionId) {
    var products = [];
    var i;
    for (i = 0; i < (db.inventoryTransactions || []).length; i++) {
      var line = db.inventoryTransactions[i];
      if (String(line.TransactionID) !== String(transactionId)) continue;
      var productId = inventoryLineProductId(line);
      var product = findById(db.inventory, "ProductID", productId);
      var qty = Number(line.Quantity);
      var price = Number(line.UnitPrice);
      products.push({
        ProductID: productId,
        ProductName: product ? product.ProductName : productId,
        Quantity: qty,
        UnitPrice: price,
        LineTotal: moneyRound(qty * price),
      });
    }
    return products;
  }

  function checkoutLinkedProducts(db, appointment, booking) {
    var lines = [];
    if (booking) {
      weddingSessionAppointments(db, booking).forEach(function (appt) {
        lines = lines.concat(inventoryLinesForAppointment(db, appt.AppointmentID));
      });
    } else if (appointment) {
      lines = inventoryLinesForAppointment(db, appointment.AppointmentID);
    }
    return lines.map(function (line) {
      var qty = Number(line.Quantity);
      var price = Number(line.UnitPrice);
      return {
        ProductID: line.ProductID,
        ProductName: line.ProductName,
        Quantity: qty,
        UnitPrice: price,
        LineTotal: moneyRound(qty * price),
      };
    });
  }

  function buildCheckoutQuote(db, input) {
    input = input || {};
    var appointment = null;
    var booking = null;
    var customerId = input.CustomerID || null;
    if (input.AppointmentID) {
      appointment = findById(db.appointments, "AppointmentID", input.AppointmentID);
      if (!appointment) throw new Error("Appointment not found.");
      customerId = appointment.CustomerID;
      booking = findWeddingBookingForAppointment(db, appointment.AppointmentID);
    }
    if (customerId) requireCustomer(db, customerId);

    var saleAppointmentId = booking
      ? booking.AppointmentID
      : appointment
        ? appointment.AppointmentID
        : null;
    var existing = null;
    if (input.TransactionID) {
      existing = findById(db.transactions, "TransactionID", input.TransactionID);
      if (!existing) throw new Error("Transaction not found.");
      if (!customerId) customerId = existing.CustomerID;
      if (!saleAppointmentId && existing.AppointmentID) {
        saleAppointmentId = existing.AppointmentID;
        appointment = findById(db.appointments, "AppointmentID", existing.AppointmentID);
        booking = findWeddingBookingForAppointment(db, existing.AppointmentID);
      }
    } else if (saleAppointmentId) {
      existing = findAppointmentSaleTransaction(db, saleAppointmentId);
    }

    var services = checkoutServices(db, appointment, booking);
    var products =
      input.LineItems && input.LineItems.length
        ? parseCheckoutLineItems(db, input.LineItems)
        : checkoutLinkedProducts(db, appointment, booking);
    if ((!products || !products.length) && existing) {
      products = productsFromTransaction(db, existing.TransactionID);
    }

    var subtotal = 0;
    var i;
    for (i = 0; i < services.length; i++) subtotal += Number(services[i].Price);
    for (i = 0; i < products.length; i++) subtotal += Number(products[i].LineTotal);
    subtotal = moneyRound(subtotal);

    var hasExplicitDiscount = Object.prototype.hasOwnProperty.call(input, "DiscountAmount");
    var hasExplicitLoyalty = Object.prototype.hasOwnProperty.call(input, "LoyaltyPoints");
    var loyaltyPoints = hasExplicitLoyalty ? Number(input.LoyaltyPoints || 0) : 0;
    if (loyaltyPoints < 0) loyaltyPoints = 0;
    var discount;
    if (!hasExplicitDiscount && !hasExplicitLoyalty && existing) {
      discount = moneyRound(Number(existing.DiscountAmount || 0));
    } else {
      discount = moneyRound(Number(input.DiscountAmount || 0) + loyaltyPoints);
    }
    var totals = applyCheckoutTotals(subtotal, discount);
    var alreadyPaid = existing ? Number(existing.AmountPaid || 0) : 0;
    var amountDue = moneyRound(Math.max(0, totals.Total - alreadyPaid));
    var customer = customerId ? findById(db.customers, "CustomerID", customerId) : null;

    return {
      AppointmentID: saleAppointmentId,
      TransactionID: existing ? existing.TransactionID : null,
      CustomerID: customerId,
      CustomerName: customer ? customer.FirstName + " " + customer.LastName : "",
      LoyaltyBalance: customer ? Number(customer.LoyaltyPoints || 0) : 0,
      IsWedding: !!booking,
      WeddingBookingID: booking ? booking.WeddingBookingID : null,
      Services: services,
      Products: products,
      Subtotal: totals.Subtotal,
      DiscountAmount: totals.Discount,
      LoyaltyPoints: loyaltyPoints,
      Tax: totals.Tax,
      Total: totals.Total,
      AmountPaid: alreadyPaid,
      AmountDue: amountDue,
      PaymentStatus: existing
        ? existing.PaymentStatus
        : paymentStatusFrom(totals.Total, alreadyPaid),
      PaymentMethod: existing ? existing.PaymentMethod : "",
    };
  }

  function quoteCheckout(input) {
    return buildCheckoutQuote(loadDb(), input);
  }

  function processCheckout(input) {
    input = input || {};
    var db = loadDb();
    var quote = buildCheckoutQuote(db, input);
    var method = assertSalePaymentMethod(input.PaymentMethod);
    var paidNow = Number(input.AmountPaid);
    if (!(paidNow >= 0)) throw new Error("Enter the amount paid.");
    if (paidNow > quote.AmountDue + 0.001) {
      throw new Error("Amount paid cannot be more than the amount due.");
    }
    if (!quote.CustomerID) throw new Error("Select a client.");

    var previouslyPaid = quote.PaymentStatus === "Paid";
    var redeemPts = Number(input.LoyaltyPoints || 0);
    if (redeemPts > 0) {
      if (redeemPts > quote.LoyaltyBalance + 0.001) {
        throw new Error("Not enough loyalty points.");
      }
      var customer = requireCustomer(db, quote.CustomerID);
      customer.LoyaltyPoints = moneyRound(Number(customer.LoyaltyPoints || 0) - redeemPts);
      db.transactions.push({
        TransactionID: nextId(db, "TXN"),
        AppointmentID: quote.AppointmentID || null,
        CustomerID: quote.CustomerID,
        TransactionDate: nowIso().slice(0, 10),
        Amount: 0,
        AmountPaid: 0,
        PaymentMethod: "Loyalty",
        PaymentStatus: "Paid",
        TaxAmount: 0,
        DiscountAmount: redeemPts,
      });
    }

    var txn = quote.TransactionID
      ? findById(db.transactions, "TransactionID", quote.TransactionID)
      : null;
    var isNew = !txn;
    if (!txn) {
      txn = {
        TransactionID: nextId(db, "TXN"),
        AppointmentID: quote.AppointmentID || null,
        CustomerID: quote.CustomerID,
        TransactionDate: nowIso().slice(0, 10),
        Amount: quote.Total,
        AmountPaid: 0,
        PaymentMethod: method,
        PaymentStatus: "Unpaid",
        TaxAmount: quote.Tax,
        DiscountAmount: quote.DiscountAmount,
      };
      db.transactions.push(txn);
      if (!quote.AppointmentID && quote.Products.length) {
        var j;
        for (j = 0; j < quote.Products.length; j++) {
          deductStockInternal(
            db,
            quote.Products[j].ProductID,
            quote.Products[j].Quantity,
            txn.TransactionID
          );
        }
      }
    }

    txn.Amount = quote.Total;
    txn.TaxAmount = quote.Tax;
    txn.DiscountAmount = quote.DiscountAmount;
    txn.PaymentMethod = method;
    txn.CustomerID = quote.CustomerID;
    txn.AppointmentID = quote.AppointmentID || txn.AppointmentID || null;
    txn.AmountPaid = moneyRound(Number(txn.AmountPaid || 0) + paidNow);
    txn.PaymentStatus = paymentStatusFrom(txn.Amount, txn.AmountPaid);
    txn.TransactionDate = nowIso().slice(0, 10);

    if (txn.PaymentStatus === "Paid" && !previouslyPaid) {
      if (txn.AppointmentID) {
        var linked = findById(db.appointments, "AppointmentID", txn.AppointmentID);
        if (linked) maybeAwardLoyalty(db, linked);
      } else {
        var walkIn = findById(db.customers, "CustomerID", txn.CustomerID);
        if (walkIn) {
          walkIn.LoyaltyPoints =
            Number(walkIn.LoyaltyPoints || 0) + loyaltyFromPaid(txn.AmountPaid);
        }
      }
    }

    saveDb(db);
    quote = buildCheckoutQuote(db, {
      AppointmentID: quote.AppointmentID,
      TransactionID: txn.TransactionID,
      CustomerID: quote.CustomerID,
    });
    return {
      Transaction: clone(txn),
      Quote: quote,
      Created: isNew,
      Partial: txn.PaymentStatus === "Partial",
      Receipt: txn.PaymentStatus === "Paid",
    };
  }

  function getOutstandingBalances() {
    var db = loadDb();
    var rows = [];
    var i;
    for (i = 0; i < (db.transactions || []).length; i++) {
      var txn = db.transactions[i];
      if (isLoyaltyRedemptionTxn(txn) || isRefundLookalike(txn) || isStockPurchaseTxn(txn)) continue;
      var status = String(txn.PaymentStatus || "");
      if (status !== "Partial" && status !== "Unpaid") continue;
      var due = moneyRound(Number(txn.Amount || 0) - Number(txn.AmountPaid || 0));
      if (due <= 0.001) continue;
      var customer = findById(db.customers, "CustomerID", txn.CustomerID);
      rows.push({
        TransactionID: txn.TransactionID,
        AppointmentID: txn.AppointmentID,
        CustomerID: txn.CustomerID,
        CustomerName: customer ? customer.FirstName + " " + customer.LastName : "",
        TransactionDate: txn.TransactionDate,
        Amount: Number(txn.Amount || 0),
        AmountPaid: Number(txn.AmountPaid || 0),
        AmountDue: due,
        PaymentMethod: txn.PaymentMethod,
        PaymentStatus: status,
      });
    }
    return rows;
  }

  function refundTransaction(transactionId, refundPaymentMethod, refundAmount) {
    var db = loadDb();
    var txn = findById(db.transactions, "TransactionID", transactionId);
    if (!txn) throw new Error("Transaction not found.");
    var result = refundSaleInternal(db, txn, refundPaymentMethod, refundAmount);
    saveDb(db);
    return {
      Original: clone(result.Original),
      Refund: clone(result.Refund),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Reset                                                               */
  /* ------------------------------------------------------------------ */

  async function resetMockData() {
    var seeded = buildSeed();
    saveDb(seeded);
    return clone(seeded);
  }

  /* ------------------------------------------------------------------ */
  /* Supabase adapters (same signatures / return shapes)                 */
  /* ------------------------------------------------------------------ */

  function getSb() {
    if (!global.supabaseClient) {
      throw new Error(
        "supabaseClient is missing. Load the Supabase JS SDK and js/supabase-client.js before js/data.js."
      );
    }
    return global.supabaseClient;
  }

  async function sbQuery(fnName, promise) {
    var res = await promise;
    if (res.error) {
      console.error(fnName, res.error);
      throw new Error(res.error.message || fnName + " failed");
    }
    return res;
  }

  function maxId(list, field) {
    var max = 0;
    (list || []).forEach(function (row) {
      var n = parseInt(String(row[field] || "").split("-").pop(), 10);
      if (!isNaN(n) && n > max) max = n;
    });
    return max;
  }

  async function hydrateFromSupabase(fnName) {
    var sb = getSb();
    var pairs = [
      [T.Customer, "customers"],
      [T.Staff, "staff"],
      [T.Service, "services"],
      [T.Appointment, "appointments"],
      [T.WeddingBooking, "weddingBookings"],
      [T.Inventory, "inventory"],
      [T.Transaction, "transactions"],
      [T.InventoryTransaction, "inventoryTransactions"],
      [T.Notification, "notifications"],
    ];
    var results = await Promise.all(
      pairs.map(function (pair) {
        return sbQuery(fnName, sb.from(pair[0]).select(schemaSelectList(pair[0])));
      })
    );
    var db = {
      customers: results[0].data || [],
      staff: results[1].data || [],
      services: results[2].data || [],
      appointments: results[3].data || [],
      weddingBookings: results[4].data || [],
      inventory: results[5].data || [],
      transactions: results[6].data || [],
      inventoryTransactions: results[7].data || [],
      notifications: results[8].data || [],
    };
    db.counters = {
      CUST: 0,
      STAFF: 0,
      SRV: 0,
      PROD: 0,
      APT: 0,
      WB: 0,
      TXN: 0,
      INVTXN: 0,
      NTF: 0,
    };
    return db;
  }

  function isGeneratedStringId(value) {
    return typeof value === "string" && GENERATED_STRING_ID.test(value);
  }

  function mappedId(idMap, value) {
    if (value == null) return value;
    if (idMap[value] != null) return idMap[value];
    if (idMap[String(value)] != null) return idMap[String(value)];
    return value;
  }

  function remapRowIds(row, idMap, skipKeys) {
    if (!row) return row;
    Object.keys(row).forEach(function (key) {
      if (skipKeys && skipKeys.indexOf(key) !== -1) return;
      row[key] = mappedId(idMap, row[key]);
    });
    return row;
  }

  function remapDeepIds(value, idMap) {
    if (value == null || typeof value !== "object") return mappedId(idMap, value);
    if (Array.isArray(value)) {
      return value.map(function (item) {
        return remapDeepIds(item, idMap);
      });
    }
    Object.keys(value).forEach(function (key) {
      var child = value[key];
      if (child && typeof child === "object") remapDeepIds(child, idMap);
      else value[key] = mappedId(idMap, child);
    });
    return value;
  }

  function payloadForInsert(table, row, keys, idMap) {
    var payload = pickSchemaFields(table, clone(row));
    remapRowIds(payload, idMap, null);
    var serialPk = SERIAL_PK[table];
    if (serialPk && keys.length === 1 && keys[0] === serialPk) {
      delete payload[serialPk];
    }
    return payload;
  }

  async function syncCollection(fnName, table, pkFields, beforeRows, afterRows, idMap) {
    var keys = typeof pkFields === "string" ? [pkFields] : pkFields;
    function rowKey(row) {
      return keys
        .map(function (k) {
          return row[k];
        })
        .join("|");
    }
    var beforeMap = {};
    (beforeRows || []).forEach(function (row) {
      beforeMap[rowKey(row)] = row;
    });
    var afterMap = {};
    (afterRows || []).forEach(function (row) {
      afterMap[rowKey(row)] = row;
    });

    var inserts = [];
    var updates = [];
    (afterRows || []).forEach(function (row) {
      var k = rowKey(row);
      if (!beforeMap[k]) inserts.push(row);
      else if (JSON.stringify(beforeMap[k]) !== JSON.stringify(row)) updates.push(row);
    });
    var deletes = (beforeRows || []).filter(function (row) {
      return !afterMap[rowKey(row)];
    });

    var sb = getSb();
    var i;
    if (inserts.length) {
      var payloads = [];
      for (i = 0; i < inserts.length; i++) {
        payloads.push(payloadForInsert(table, inserts[i], keys, idMap));
      }
      var inserted = await sbQuery(fnName, sb.from(table).insert(payloads).select(schemaSelectList(table)));
      var savedRows = inserted.data || [];
      for (i = 0; i < inserts.length; i++) {
        var original = inserts[i];
        var oldPk = keys.length === 1 ? original[keys[0]] : null;
        var saved = savedRows[i];
        if (saved && keys.length === 1 && oldPk != null && saved[keys[0]] != null) {
          idMap[oldPk] = saved[keys[0]];
          idMap[String(oldPk)] = saved[keys[0]];
          original[keys[0]] = saved[keys[0]];
        }
        remapRowIds(original, idMap, null);
      }
    }
    await Promise.all(
      updates.map(function (row) {
        remapRowIds(row, idMap, null);
        var updateQ = sb.from(table).update(pickSchemaFields(table, row));
        keys.forEach(function (pk) {
          updateQ = updateQ.eq(pk, mappedId(idMap, row[pk]));
        });
        return sbQuery(fnName, updateQ);
      })
    );
    await Promise.all(
      deletes.map(function (row) {
        var deleteQ = sb.from(table).delete();
        keys.forEach(function (pk) {
          deleteQ = deleteQ.eq(pk, mappedId(idMap, row[pk]));
        });
        return sbQuery(fnName, deleteQ);
      })
    );
  }

  async function flushToSupabase(fnName, before, after, idMap) {
    idMap = idMap || {};
    await syncCollection(fnName, T.Customer, "CustomerID", before.customers, after.customers, idMap);
    await syncCollection(fnName, T.Staff, "StaffID", before.staff, after.staff, idMap);
    await syncCollection(fnName, T.Service, "ServiceID", before.services, after.services, idMap);
    await syncCollection(fnName, T.Inventory, "ProductID", before.inventory, after.inventory, idMap);
    await syncCollection(fnName, T.Appointment, "AppointmentID", before.appointments, after.appointments, idMap);
    await syncCollection(
      fnName,
      T.Transaction,
      "TransactionID",
      before.transactions,
      after.transactions,
      idMap
    );
    await syncCollection(
      fnName,
      T.WeddingBooking,
      "WeddingBookingID",
      before.weddingBookings,
      after.weddingBookings,
      idMap
    );
    await syncCollection(
      fnName,
      T.InventoryTransaction,
      ["ProductID", "TransactionID"],
      before.inventoryTransactions,
      after.inventoryTransactions,
      idMap
    );
    await syncCollection(
      fnName,
      T.Notification,
      "NotificationID",
      before.notifications,
      after.notifications,
      idMap
    );
    return idMap;
  }

  async function runOnSupabase(fnName, inner) {
    var before = await hydrateFromSupabase(fnName);
    memoryDb = clone(before);
    supabaseMode = true;
    try {
      var result = await inner();
      var idMap = await flushToSupabase(fnName, before, memoryDb, {});
      return remapDeepIds(result, idMap);
    } finally {
      supabaseMode = false;
      memoryDb = null;
    }
  }

  async function sbSelectAll(fnName, table) {
    var cols = schemaSelectList(table);
    var res = await sbQuery(fnName, getSb().from(table).select(cols));
    return res.data || [];
  }

  async function sbSelectById(fnName, table, pk, id) {
    var res = await sbQuery(
      fnName,
      getSb().from(table).select(schemaSelectList(table)).eq(pk, id).maybeSingle()
    );
    return res.data || null;
  }

  function flattenAppointmentRow(row) {
    if (!row) return row;
    var customer = row.CUSTOMER;
    var staff = row.STAFF;
    var service = row.SERVICE;
    if (customer && !Array.isArray(customer)) {
      row.CustomerName = String(customer.FirstName || "") + " " + String(customer.LastName || "");
      row.CustomerName = row.CustomerName.trim();
    }
    if (staff && !Array.isArray(staff)) {
      row.StaffName = String(staff.FirstName || "") + " " + String(staff.LastName || "");
      row.StaffName = row.StaffName.trim();
    }
    if (service && !Array.isArray(service)) {
      row.ServiceName = service.ServiceName;
    }
    return row;
  }

  function appointmentEmbedSelect() {
    return (
      schemaSelectList(T.Appointment) +
      ", CUSTOMER(CustomerID, FirstName, LastName, Email, Phone)" +
      ", STAFF(StaffID, FirstName, LastName, Role)" +
      ", SERVICE(ServiceID, ServiceName, Duration, Price)"
    );
  }

  function exportFn(fnName, localFn) {
    return function () {
      var args = arguments;
      if (!USE_SUPABASE) return localFn.apply(null, args);
      return runOnSupabase(fnName, function () {
        return localFn.apply(null, args);
      });
    };
  }

  function withHydratedRead(fnName, fn) {
    if (!USE_SUPABASE) return Promise.resolve(fn());
    return hydrateFromSupabase(fnName).then(function (db) {
      memoryDb = clone(db);
      supabaseMode = true;
      try {
        return fn();
      } finally {
        supabaseMode = false;
        memoryDb = null;
      }
    });
  }

  async function exportedGetCustomers() {
    var scopedId = viewerCustomerId();
    if (scopedId) {
      if (!USE_SUPABASE) return getCustomers();
      var own = await sbSelectById("getCustomers", T.Customer, "CustomerID", scopedId);
      return own ? [own] : [];
    }
    if (!USE_SUPABASE) return getCustomers();
    return sbSelectAll("getCustomers", T.Customer);
  }

  async function exportedGetCustomerById(id) {
    assertCanViewCustomer(id);
    if (!USE_SUPABASE) return getCustomerById(id);
    return sbSelectById("getCustomerById", T.Customer, "CustomerID", id);
  }

  async function exportedArchiveProfile(id) {
    if (!USE_SUPABASE) return archiveProfile(id);
    var customer = await sbSelectById("archiveProfile", T.Customer, "CustomerID", id);
    if (!customer) throw new Error("Customer not found.");
    var res = await sbQuery(
      "archiveProfile",
      getSb()
        .from(T.Appointment)
        .select("AppointmentID, CustomerID, AppointmentDate, AppointmentTime, Status")
        .eq("CustomerID", id)
    );
    if (hasUpcomingAppointments({ appointments: res.data || [] }, id)) {
      throw new Error("Cannot archive a client who has upcoming appointments.");
    }
    return {
      stubbed: true,
      message: SCHEMA_UNAVAILABLE,
      customer: customer,
    };
  }

  async function exportedGetClientDetails(customerId) {
    assertCanViewCustomer(customerId);
    if (!USE_SUPABASE) return getClientDetails(customerId);

    var parts = await Promise.all([
      sbQuery(
        "getClientDetails",
        getSb()
          .from(T.Customer)
          .select(schemaSelectList(T.Customer))
          .eq("CustomerID", customerId)
          .maybeSingle()
      ),
      sbQuery(
        "getClientDetails",
        getSb()
          .from(T.Appointment)
          .select(appointmentEmbedSelect())
          .eq("CustomerID", customerId)
      ).catch(function () {
        return sbQuery(
          "getClientDetails",
          getSb().from(T.Appointment).select(schemaSelectList(T.Appointment)).eq("CustomerID", customerId)
        );
      }),
      sbQuery(
        "getClientDetails",
        getSb()
          .from(T.Transaction)
          .select(
            "TransactionID, AppointmentID, CustomerID, TransactionDate, Amount, AmountPaid, PaymentMethod, PaymentStatus, TaxAmount, DiscountAmount"
          )
          .eq("CustomerID", customerId)
      ).catch(function (err) {
        console.error("getClientDetails TRANSACTION query failed", err);
        return { data: [] };
      }),
      sbQuery(
        "getClientDetails",
        getSb().from(T.WeddingBooking).select(schemaSelectList(T.WeddingBooking))
      ).catch(function (err) {
        console.error("getClientDetails WEDDINGBOOKING query failed", err);
        return { data: [] };
      }),
    ]);
    var customer = parts[0].data;
    if (!customer) {
      throw new Error(
        "getClientDetails: no row in CUSTOMER for CustomerID=" + String(customerId)
      );
    }
    var appointments = (parts[1].data || []).map(flattenAppointmentRow);
    var transactions = parts[2].data || [];
    var weddingBookings = parts[3].data || [];

    return {
      customer: customer,
      appointments: appointments,
      loyalty: loyaltyFromRecords(
        customerId,
        appointments,
        transactions,
        customer,
        weddingBookings
      ),
    };
  }

  async function exportedViewServiceHistory(customerId) {
    var details = await exportedGetClientDetails(customerId);
    return details.appointments;
  }

  async function exportedGetStaff() {
    if (!USE_SUPABASE) return getStaff();
    return sbSelectAll("getStaff", T.Staff);
  }

  async function exportedGetServices() {
    if (!USE_SUPABASE) return getServices();
    return sbSelectAll("getServices", T.Service);
  }

  async function exportedGetAppointments() {
    try {
      var customerId = viewerCustomerId();
      if (!USE_SUPABASE) return getAppointments();
      var query = getSb().from(T.Appointment).select(appointmentEmbedSelect());
      if (customerId) query = query.eq("CustomerID", customerId);
      try {
        var res = await sbQuery("getAppointments", query);
        return (res.data || []).map(flattenAppointmentRow);
      } catch (joinErr) {
        console.warn("getAppointments join fallback", joinErr);
        if (customerId) {
          var plain = await sbQuery(
            "getAppointments",
            getSb().from(T.Appointment).select(schemaSelectList(T.Appointment)).eq("CustomerID", customerId)
          );
          return plain.data || [];
        }
        return sbSelectAll("getAppointments", T.Appointment);
      }
    } catch (err) {
      console.error("getAppointments list fetch failed", {
        message: err && err.message,
        stack: err && err.stack,
        error: err,
      });
      throw err;
    }
  }

  async function exportedGetInventory() {
    try {
      if (!USE_SUPABASE) {
        var local = await getInventory();
        console.log("getInventory mock rows", local);
        return local;
      }
      return await sbSelectAll("getInventory", T.Inventory);
    } catch (err) {
      console.error("getInventory failed", {
        table: T.Inventory,
        select: "*",
        columns: SCHEMA_COLUMNS[T.Inventory],
        message: err && err.message,
        stack: err && err.stack,
        error: err,
      });
      throw err;
    }
  }

  async function exportedGetWeddingBookings() {
    if (!USE_SUPABASE) return getWeddingBookings();
    return sbSelectAll("getWeddingBookings", T.WeddingBooking);
  }

  async function exportedGetTransactions() {
    if (!USE_SUPABASE) return getTransactions();
    return sbSelectAll("getTransactions", T.Transaction);
  }

  async function exportedGetInventoryTransactions() {
    if (!USE_SUPABASE) return getInventoryTransactions();
    return sbSelectAll("getInventoryTransactions", T.InventoryTransaction);
  }

  async function exportedGetProductPurchaseHistory(productId) {
    if (!USE_SUPABASE) return getProductPurchaseHistory(productId);

    var lineRes;
    try {
      lineRes = await sbQuery(
        "getProductPurchaseHistory",
        getSb()
          .from(T.InventoryTransaction)
          .select(
            "TransactionID, ProductID, Quantity, UnitPrice, TRANSACTION(TransactionID, TransactionDate, PaymentMethod, AppointmentID, AmountPaid)"
          )
          .eq("ProductID", productId)
      );
    } catch (joinErr) {
      lineRes = await sbQuery(
        "getProductPurchaseHistory",
        getSb()
          .from(T.InventoryTransaction)
          .select("TransactionID, ProductID, Quantity, UnitPrice")
          .eq("ProductID", productId)
      );
    }
    var lines = lineRes.data || [];
    if (!lines.length) return [];

    var txns = {};
    var missingIds = [];
    lines.forEach(function (line) {
      var embedded = line.TRANSACTION;
      if (embedded && !Array.isArray(embedded)) {
        txns[String(line.TransactionID)] = embedded;
        return;
      }
      var id = line.TransactionID;
      if (id != null && !txns[String(id)]) missingIds.push(id);
    });
    if (missingIds.length) {
      var txnRes = await sbQuery(
        "getProductPurchaseHistory",
        getSb()
          .from(T.Transaction)
          .select("TransactionID, TransactionDate, PaymentMethod, AppointmentID, AmountPaid")
          .in("TransactionID", missingIds)
      );
      (txnRes.data || []).forEach(function (txn) {
        txns[String(txn.TransactionID)] = txn;
      });
    }

    var rows = [];
    lines.forEach(function (line) {
      var txn = txns[String(line.TransactionID)];
      if (!isStockPurchaseTransaction(txn)) return;
      var quantity = Number(line.Quantity);
      var unitCost = Number(line.UnitPrice);
      rows.push({
        PurchaseDate: txn.TransactionDate,
        Quantity: quantity,
        UnitCost: unitCost,
        TotalCost: quantity * unitCost,
        TransactionID: txn.TransactionID,
      });
    });
    rows.sort(function (a, b) {
      return String(b.PurchaseDate || "").localeCompare(String(a.PurchaseDate || ""));
    });
    return rows;
  }

  async function exportedGetAppointmentProductUsages(appointmentId) {
    if (!USE_SUPABASE) return getAppointmentProductUsages(appointmentId);
    var txnRes = await sbQuery(
      "getAppointmentProductUsages",
      getSb()
        .from(T.Transaction)
        .select("TransactionID, AppointmentID, CustomerID")
        .eq("AppointmentID", appointmentId)
    );
    var transactions = txnRes.data || [];
    var txnIds = transactions.map(function (txn) {
      return txn.TransactionID;
    });
    var lines = [];
    if (txnIds.length) {
      var invRes = await sbQuery(
        "getAppointmentProductUsages",
        getSb()
          .from(T.InventoryTransaction)
          .select("TransactionID, ProductID, UnitPrice, Quantity")
          .in("TransactionID", txnIds)
      );
      lines = invRes.data || [];
    }
    var productIds = [];
    var seenProd = {};
    lines.forEach(function (line) {
      var pid = line.ProductID;
      if (pid == null || seenProd[String(pid)]) return;
      seenProd[String(pid)] = true;
      productIds.push(pid);
    });
    var products = [];
    if (productIds.length) {
      var prodRes = await sbQuery(
        "getAppointmentProductUsages",
        getSb()
          .from(T.Inventory)
          .select("ProductID, ProductName, UnitPrice")
          .in("ProductID", productIds)
      );
      products = prodRes.data || [];
    }
    var db = {
      transactions: transactions,
      inventoryTransactions: lines,
      inventory: products,
    };
    return inventoryLinesForAppointment(db, appointmentId);
  }

  async function exportedCheckLowStock() {
    if (!USE_SUPABASE) return checkLowStock();
    var items = await sbSelectAll("checkLowStock", T.Inventory);
    var low = [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].IsActive === false) continue;
      var hand = items[i].Quantity != null ? Number(items[i].Quantity) : Number(items[i].StockLevel);
      if (hand < Number(items[i].MinStockLevel)) low.push(items[i]);
    }
    return low;
  }

  async function exportedCheckAppointmentConflict(staffId, date, time, duration) {
    if (!USE_SUPABASE) return checkAppointmentConflict(staffId, date, time, duration);
    var apptRes = await sbQuery(
      "checkAppointmentConflict",
      getSb()
        .from(T.Appointment)
        .select("AppointmentID, StaffID, AppointmentDate, AppointmentTime, Duration, Status")
        .eq("StaffID", staffId)
        .eq("AppointmentDate", date)
    );
    var appointments = apptRes.data || [];
    var conflicts = findConflicts(
      { appointments: appointments },
      staffId,
      date,
      time,
      duration,
      null
    );
    return { hasConflict: conflicts.length > 0, conflicts: conflicts };
  }

  async function exportedResetMockData() {
    if (USE_SUPABASE) {
      console.warn(
        "resetMockData: skipped while USE_SUPABASE is true (remote tables are not wiped)."
      );
      return hydrateFromSupabase("resetMockData");
    }
    return resetMockData();
  }

  var api = {
    getCustomers: exportedGetCustomers,
    getCustomerById: exportedGetCustomerById,
    getClientDetails: exportedGetClientDetails,
    viewServiceHistory: exportedViewServiceHistory,
    createCustomer: exportFn("createCustomer", createCustomer),
    updateCustomer: exportFn("updateCustomer", updateCustomer),
    registerCustomer: exportFn("registerCustomer", registerCustomer),
    updateProfile: exportFn("updateProfile", updateProfile),
    archiveProfile: exportFn("archiveProfile", archiveProfile),
    findAccountByAuth: function (authUserId, email) {
      return withHydratedRead("findAccountByAuth", function () {
        return findAccountByAuth(authUserId, email);
      });
    },
    linkAuthUserId: exportFn("linkAuthUserId", linkAuthUserId),
    createStaffMember: exportFn("createStaffMember", createStaffMember),
    updateStaffMember: exportFn("updateStaffMember", updateStaffMember),
    updateStaffRole: exportFn("updateStaffRole", updateStaffRole),
    deactivateAccount: exportFn("deactivateAccount", deactivateAccount),
    reactivateAccount: exportFn("reactivateAccount", reactivateAccount),
    updateOwnProfile: exportFn("updateOwnProfile", updateOwnProfile),
    assertEmailUnused: function (email, exclude) {
      return withHydratedRead("assertEmailUnused", function () {
        assertEmailUnused(loadDb(), email, exclude || null);
        return true;
      });
    },
    getStaff: exportedGetStaff,
    getServices: exportedGetServices,
    getAppointments: exportedGetAppointments,
    createAppointment: exportFn("createAppointment", createAppointment),
    updateAppointment: exportFn("updateAppointment", updateAppointment),
    cancelAppointment: exportFn("cancelAppointment", cancelAppointment),
    recordAppointmentProductUsage: exportFn(
      "recordAppointmentProductUsage",
      recordAppointmentProductUsage
    ),
    getAppointmentProductUsages: exportedGetAppointmentProductUsages,
    getInventoryTransactions: exportedGetInventoryTransactions,
    checkAppointmentConflict: exportedCheckAppointmentConflict,
    getInventory: exportedGetInventory,
    createProduct: exportFn("createProduct", createProduct),
    updateProduct: exportFn("updateProduct", updateProduct),
    discontinueProduct: exportFn("discontinueProduct", discontinueProduct),
    deductStock: exportFn("deductStock", deductStock),
    restockProduct: exportFn("restockProduct", restockProduct),
    getProductPurchaseHistory: exportedGetProductPurchaseHistory,
    checkLowStock: exportedCheckLowStock,
    getWeddingBookings: exportedGetWeddingBookings,
    createWeddingBooking: exportFn("createWeddingBooking", createWeddingBooking),
    calculateWeddingTotal: exportFn("calculateWeddingTotal", calculateWeddingTotal),
    refundWeddingDeposit: exportFn("refundWeddingDeposit", refundWeddingDeposit),
    calculateLoyaltyPoints: exportFn("calculateLoyaltyPoints", calculateLoyaltyPoints),
    redeemLoyaltyPoints: exportFn("redeemLoyaltyPoints", redeemLoyaltyPoints),
    getTransactions: exportedGetTransactions,
    createTransaction: exportFn("createTransaction", createTransaction),
    quoteCheckout: function (input) {
      return withHydratedRead("quoteCheckout", function () {
        return quoteCheckout(input);
      });
    },
    processCheckout: exportFn("processCheckout", processCheckout),
    getOutstandingBalances: function () {
      return withHydratedRead("getOutstandingBalances", function () {
        return getOutstandingBalances();
      });
    },
    refundTransaction: exportFn("refundTransaction", refundTransaction),
    SALE_PAYMENT_METHODS: SALE_PAYMENT_METHODS,
    resetMockData: exportedResetMockData,
    BUSINESS_HOURS: BUSINESS_HOURS,
    staffHasOpenSlot: staffHasOpenSlot,
    isDateFullyBooked: isDateFullyBooked,
    bookPublicFirstVisit: exportFn("bookPublicFirstVisit", bookPublicFirstVisit),
  };

  global.RootzData = api;
  global.resetMockData = exportedResetMockData;
  global.USE_SUPABASE = USE_SUPABASE;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }

  if (global.localStorage && !USE_SUPABASE) {
    loadDb();
  }
})(typeof window !== "undefined" ? window : globalThis);
