(function () {
  "use strict";

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function localYmd(date) {
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  }

  function formatZar(amount) {
    return new Intl.NumberFormat("en-ZA", {
      style: "currency",
      currency: "ZAR",
      minimumFractionDigits: 2,
    }).format(amount);
  }

  function statusClass(status) {
    return "badge-status " + String(status || "").toLowerCase().replace(/\s+/g, "-");
  }

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function monthLabel(date) {
    return date.toLocaleDateString("en-ZA", { month: "long", year: "numeric" });
  }

  async function loadDashboard() {
    var today = new Date();
    var ymd = localYmd(today);
    var monthPrefix = ymd.slice(0, 7);

    var packed = await Promise.all([
      RootzData.getAppointments(),
      RootzData.getCustomers(),
      RootzData.getStaff(),
      RootzData.getServices(),
      RootzData.getWeddingBookings(),
      RootzData.getTransactions(),
      RootzData.checkLowStock(),
      RootzData.getOutstandingBalances(),
    ]);
    var appointments = packed[0];
    var customers = packed[1];
    var staff = packed[2];
    var services = packed[3];
    var weddings = packed[4];
    var transactions = packed[5];
    var lowStock = packed[6];
    var outstanding = packed[7];

    var customerName = {};
    customers.forEach(function (c) {
      var label = (c.FirstName || "") + " " + (c.LastName || "");
      label = label.trim();
      customerName[c.CustomerID] = label;
      customerName[String(c.CustomerID)] = label;
    });
    var staffName = {};
    staff.forEach(function (s) {
      staffName[s.StaffID] = s.FirstName + " " + s.LastName;
    });
    var serviceName = {};
    services.forEach(function (s) {
      serviceName[s.ServiceID] = s.ServiceName;
    });

    var todayAppts = appointments.filter(function (a) {
      return a.AppointmentDate === ymd && a.Status !== "Cancelled";
    });
    todayAppts.sort(function (a, b) {
      return String(a.AppointmentTime).localeCompare(String(b.AppointmentTime));
    });

    var upcomingWeddings = weddings.filter(function (w) {
      return w.WeddingDate >= ymd && w.WeddingStatus !== "Cancelled";
    });
    upcomingWeddings.sort(function (a, b) {
      return String(a.WeddingDate).localeCompare(String(b.WeddingDate));
    });

    var monthRevenue = transactions.reduce(function (sum, txn) {
      if (!txn.TransactionDate || txn.TransactionDate.indexOf(monthPrefix) !== 0) return sum;
      if (txn.PaymentMethod === "Loyalty") return sum;
      return sum + Number(txn.AmountPaid || 0);
    }, 0);

    setText("statTodayAppointments", String(todayAppts.length));
    setText(
      "statTodayHint",
      todayAppts.length
        ? "On the book for " + today.toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long" })
        : "None booked for " + today.toLocaleDateString("en-ZA", { day: "numeric", month: "long" })
    );

    setText("statLowStock", String(lowStock.length));
    setText(
      "statLowStockHint",
      lowStock.length ? "Items below reorder level" : "All products are above threshold"
    );

    setText("statUpcomingWeddings", String(upcomingWeddings.length));
    setText(
      "statWeddingsHint",
      upcomingWeddings.length
        ? "Confirmed / in-progress wedding dates ahead"
        : "No upcoming wedding bookings"
    );

    setText("statRevenue", formatZar(monthRevenue));
    setText("statRevenueHint", "Amount paid in " + monthLabel(today));
    setText("qsAppointments", String(appointments.length));
    setText("qsClients", String(customers.length));
    setText("qsLowStock", String(lowStock.length));
    setText("qsRevenue", formatZar(monthRevenue));

    renderTodayList(todayAppts, customerName, staffName, serviceName);
    renderLowStock(lowStock);
    renderWeddings(upcomingWeddings, customerName, appointments);
    renderOutstanding(outstanding);
  }

  function renderOutstanding(rows) {
    var tbody = document.getElementById("outstandingBody");
    if (!tbody) return;
    if (!rows || !rows.length) {
      tbody.innerHTML =
        RootzLayout.emptyRow(5, {
          icon: "cash-register",
          title: "All caught up",
          message: "There are no outstanding balances to follow up.",
        });
      return;
    }
    tbody.innerHTML = rows
      .map(function (row) {
        var href = row.AppointmentID
          ? "checkout.html?appointmentId=" + encodeURIComponent(row.AppointmentID)
          : "checkout.html?transactionId=" + encodeURIComponent(row.TransactionID);
        return (
          "<tr>" +
          "<td>" +
          (row.CustomerName || row.CustomerID || "Walk-in") +
          "</td>" +
          "<td>" +
          (row.TransactionDate || "") +
          "</td>" +
          '<td><span class="' +
          statusClass(row.PaymentStatus) +
          '">' +
          row.PaymentStatus +
          "</span></td>" +
          "<td>" +
          formatZar(row.AmountDue) +
          "</td>" +
          '<td><a class="btn btn-sm btn-rootz" href="' +
          href +
          '">Collect</a></td>' +
          "</tr>"
        );
      })
      .join("");
  }

  function renderTodayList(rows, customerName, staffName, serviceName) {
    var tbody = document.getElementById("todayAppointmentsBody");
    if (!tbody) return;
    if (!rows.length) {
      tbody.innerHTML =
        RootzLayout.emptyRow(5, {
          icon: "calendar-day",
          title: "A quiet day",
          message: "No appointments are scheduled for today.",
          href: "appointments.html",
          actionLabel: "Book an appointment",
        });
      return;
    }
    tbody.innerHTML = rows
      .map(function (a) {
        return (
          "<tr>" +
          "<td>" +
          a.AppointmentTime +
          "</td>" +
          "<td>" +
          (customerName[a.CustomerID] || a.CustomerID) +
          "</td>" +
          "<td>" +
          (serviceName[a.ServiceID] || a.ServiceID) +
          "</td>" +
          "<td>" +
          (staffName[a.StaffID] || a.StaffID) +
          "</td>" +
          '<td><span class="' +
          statusClass(a.Status) +
          '">' +
          a.Status +
          "</span></td>" +
          "</tr>"
        );
      })
      .join("");
  }

  function renderLowStock(items) {
    var tbody = document.getElementById("lowStockBody");
    if (!tbody) return;
    if (!items.length) {
      tbody.innerHTML = RootzLayout.emptyRow(4, {
        icon: "boxes-stacked",
        title: "Stock looks healthy",
        message: "No products are below their reorder level.",
      });
      return;
    }
    tbody.innerHTML = items
      .map(function (p) {
        return (
          "<tr>" +
          "<td>" +
          p.ProductName +
          "</td>" +
          "<td>" +
          p.Category +
          "</td>" +
          "<td>" +
          p.StockLevel +
          "</td>" +
          "<td>" +
          p.MinStockLevel +
          "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  function weddingClientName(w, customerName, appointments) {
    var cid = w && w.CustomerID;
    if ((cid == null || cid === "") && appointments) {
      var i;
      for (i = 0; i < appointments.length; i++) {
        if (String(appointments[i].AppointmentID) === String(w.AppointmentID)) {
          cid = appointments[i].CustomerID;
          if (appointments[i].CustomerName) return appointments[i].CustomerName;
          break;
        }
      }
    }
    if (cid != null && cid !== "") {
      return customerName[String(cid)] || customerName[cid] || "Client";
    }
    return "Client";
  }

  function renderWeddings(rows, customerName, appointments) {
    var tbody = document.getElementById("upcomingWeddingsBody");
    if (!tbody) return;
    if (!rows.length) {
      tbody.innerHTML = RootzLayout.emptyRow(4, {
        icon: "gem",
        title: "No upcoming weddings",
        message: "Wedding bookings will appear here once they are confirmed.",
      });
      return;
    }
    tbody.innerHTML = rows
      .map(function (w) {
        return (
          "<tr>" +
          "<td>" +
          w.WeddingDate +
          "</td>" +
          "<td>" +
          weddingClientName(w, customerName, appointments) +
          "</td>" +
          "<td>" +
          w.NumberOfSessions +
          "</td>" +
          '<td><span class="' +
          statusClass(w.WeddingStatus) +
          '">' +
          w.WeddingStatus +
          "</span></td>" +
          "</tr>"
        );
      })
      .join("");
  }

  document.addEventListener("DOMContentLoaded", function () {
    RootzLayout.init(["Owner", "Assistant"])
      .then(function (user) {
        if (!user) return;
        return loadDashboard().finally(function () {
          RootzLayout.setPageLoading(false);
        });
      })
      .catch(function (err) {
        console.error(err);
        setText("statTodayHint", "Could not load dashboard data.");
        RootzLayout.setPageLoading(false);
      });
  });
})();
