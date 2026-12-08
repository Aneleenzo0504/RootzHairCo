(function () {
  "use strict";

  var NOTICE_HOURS = 12;
  var LATE_FEE = 150;
  var cache = {
    user: null,
    appointments: [],
    customers: [],
    staff: [],
    services: [],
    products: [],
    usageByAppointment: {},
    txnByAppointment: {},
  };
  var maps = { customers: {}, staff: {}, services: {}, products: {} };
  var modalAppointment;
  var modalReschedule;
  var modalCancel;
  var modalProducts;
  var wizardStep = 1;
  var calCursor = { year: 0, month: 0 };
  var QUICK_DEFAULT = {
    "Very Short": "Buzz Cut",
    Short: "Ear Length (Pixie)",
    Medium: "Chin Length (Bob)",
    Long: "Armpit Length",
    "Extra Long": "Tailbone Length",
  };

  function customerById(id) {
    if (maps.customers[id]) return maps.customers[id];
    for (var i = 0; i < cache.customers.length; i++) {
      if (String(cache.customers[i].CustomerID) === String(id)) return cache.customers[i];
    }
    return null;
  }

  function appointmentById(id) {
    var wanted = String(id);
    for (var i = 0; i < (cache.appointments || []).length; i++) {
      if (String(cache.appointments[i].AppointmentID) === wanted) return cache.appointments[i];
    }
    return null;
  }

  var uiListenersBound = false;
  var pageshowBound = false;

  function $(id) {
    return document.getElementById(id);
  }

  function statusClass(status) {
    return "badge-status " + String(status || "").toLowerCase().replace(/\s+/g, "-");
  }

  function formatZar(amount) {
    return new Intl.NumberFormat("en-ZA", {
      style: "currency",
      currency: "ZAR",
      minimumFractionDigits: 2,
    }).format(Number(amount) || 0);
  }

  function isRefundTxn(txn) {
    if (!txn) return false;
    if (String(txn.PaymentStatus || "") === "Refunded") return true;
    var discount = Number(txn.DiscountAmount || 0);
    var amount = Number(txn.Amount || 0);
    return discount > 0 && Math.abs(discount - amount) < 0.001;
  }

  function isNonSaleTxn(txn) {
    if (!txn) return true;
    var method = String(txn.PaymentMethod || "").toLowerCase();
    return method === "loyalty" || method === "stock purchase";
  }

  function paymentStateFor(appointmentId) {
    var entry = cache.txnByAppointment[String(appointmentId)];
    if (!entry) {
      return { status: "Unpaid", outstanding: 0, txn: null };
    }
    if (entry.status === "Refunded") {
      return { status: "Refunded", outstanding: 0, txn: entry.txn };
    }
    var txn = entry.txn;
    var status = txn ? String(txn.PaymentStatus || "Unpaid") : "Unpaid";
    if (status !== "Paid" && status !== "Partial" && status !== "Unpaid" && status !== "Refunded") {
      status = "Unpaid";
    }
    var outstanding = txn
      ? Math.max(0, Number(txn.Amount || 0) - Number(txn.AmountPaid || 0))
      : 0;
    return { status: status, outstanding: outstanding, txn: txn };
  }

  function checkoutHref(appointmentId) {
    return "checkout.html?appointmentId=" + encodeURIComponent(appointmentId);
  }

  function completedPaymentActions(appointmentId) {
    var pay = paymentStateFor(appointmentId);
    var href = checkoutHref(appointmentId);
    if (pay.status === "Refunded") {
      return '<span class="' + statusClass("Refunded") + '">Refunded</span>';
    }
    if (pay.status === "Paid") {
      return (
        '<span class="' +
        statusClass("Paid") +
        ' me-2">Paid</span>' +
        '<a class="btn btn-sm btn-outline-rootz" href="' +
        href +
        '">View receipt</a>'
      );
    }
    if (pay.status === "Partial") {
      return (
        '<a class="btn btn-sm btn-collect-balance" href="' +
        href +
        '">Collect balance · ' +
        formatZar(pay.outstanding) +
        "</a>"
      );
    }
    return (
      '<a class="btn btn-sm btn-rootz" href="' +
      href +
      '">Take payment</a>'
    );
  }

  function completedStatusCell(status, appointmentId) {
    var pay = paymentStateFor(appointmentId);
    var payBadge = "";
    if (pay.status === "Refunded") {
      payBadge = ' <span class="' + statusClass("Refunded") + '">Refunded</span>';
    } else if (pay.status === "Paid" || pay.status === "Partial" || pay.status === "Unpaid") {
      payBadge = ' <span class="' + statusClass(pay.status) + '">' + pay.status + "</span>";
    }
    return (
      '<span class="' +
      statusClass(status) +
      '">' +
      status +
      "</span>" +
      payBadge
    );
  }

  async function refreshPaymentIndex() {
    var txns = [];
    try {
      txns = await RootzData.getTransactions();
    } catch (err) {
      console.error("refreshPaymentIndex getTransactions failed", err);
      txns = [];
    }
    var byAppt = {};
    (txns || []).forEach(function (txn) {
      if (!txn || txn.AppointmentID == null || txn.AppointmentID === "") return;
      if (isNonSaleTxn(txn)) return;
      var key = String(txn.AppointmentID);
      var slot = byAppt[key] || { primary: null, refunded: false };
      if (isRefundTxn(txn)) {
        slot.refunded = true;
      } else {
        slot.primary = txn;
      }
      byAppt[key] = slot;
    });
    cache.txnByAppointment = {};
    Object.keys(byAppt).forEach(function (key) {
      var slot = byAppt[key];
      var primary = slot.primary;
      if (
        slot.refunded &&
        (!primary ||
          (Number(primary.AmountPaid || 0) <= 0.001 && Number(primary.Amount || 0) > 0))
      ) {
        cache.txnByAppointment[key] = { status: "Refunded", txn: primary };
        return;
      }
      if (primary && String(primary.PaymentStatus || "") === "Refunded") {
        cache.txnByAppointment[key] = { status: "Refunded", txn: primary };
        return;
      }
      cache.txnByAppointment[key] = {
        status: primary ? String(primary.PaymentStatus || "Unpaid") : "Unpaid",
        txn: primary,
      };
    });
  }

  function hoursUntil(date, time) {
    var stamp = String(time || "00:00");
    if (stamp.length === 5) stamp += ":00";
    return (new Date(date + "T" + stamp).getTime() - Date.now()) / 36e5;
  }

  function formatWhen(date, time) {
    var stamp = String(time || "00:00");
    if (stamp.length === 5) stamp += ":00";
    var d = new Date(date + "T" + stamp);
    if (isNaN(d.getTime())) return date + " " + time;
    return d.toLocaleString("en-ZA", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function durationOf(appt) {
    if (appt.Duration) return Number(appt.Duration);
    var service = maps.services[appt.ServiceID];
    return service ? Number(service.Duration) : 60;
  }

  function showAlert(message, kind) {
    if (window.RootzLayout && RootzLayout.toast) RootzLayout.toast(message, kind || "success");
  }

  function setError(id, message) {
    var box = $(id);
    if (!box) return;
    if (!message) {
      box.classList.add("d-none");
      box.textContent = "";
      return;
    }
    box.textContent = message;
    box.classList.remove("d-none");
  }

  function fillSelect(select, items, getValue, getLabel, selected) {
    select.innerHTML = items
      .map(function (item) {
        var value = getValue(item);
        var sel = value === selected ? " selected" : "";
        return '<option value="' + value + '"' + sel + ">" + getLabel(item) + "</option>";
      })
      .join("");
  }

  function visibleAppointments() {
    var status = $("filterStatus").value;
    return cache.appointments.filter(function (a) {
      if (a.IsWedding) return false;
      if (cache.user && cache.user.Role === "Client" && a.CustomerID !== cache.user.CustomerID) {
        return false;
      }
      if (status && a.Status !== status) return false;
      return true;
    });
  }

  function ownsAppointment(appt) {
    if (!cache.user || cache.user.Role !== "Client") return true;
    return appt && String(appt.CustomerID) === String(cache.user.CustomerID);
  }

  function canMutate(appt) {
    if (!ownsAppointment(appt)) return false;
    return appt.Status === "Pending" || appt.Status === "Confirmed";
  }

  function renderTable() {
    var tbody = $("appointmentsBody");
    var rows = visibleAppointments().slice().sort(function (a, b) {
      var left = String(a.AppointmentDate) + " " + String(a.AppointmentTime);
      var right = String(b.AppointmentDate) + " " + String(b.AppointmentTime);
      return right.localeCompare(left);
    });

    if (!rows.length) {
      tbody.innerHTML = RootzLayout.emptyRow(7, {
        icon: "calendar-check",
        title: "No appointments yet",
        message: "Book a visit and it will show up here.",
        action: "new-appointment",
        actionLabel: "New Appointment",
      });
      return;
    }

    tbody.innerHTML = rows
      .map(function (a) {
        var customer = customerById(a.CustomerID);
        var staff = maps.staff[a.StaffID];
        var service = maps.services[a.ServiceID];
        var isStaff = cache.user && cache.user.Role !== "Client";
        var terminal =
          a.Status === "Completed" || a.Status === "Cancelled" || a.Status === "No-show";
        var actions = "";
        if (terminal) {
          if (isStaff && a.Status === "Completed") {
            actions = completedPaymentActions(a.AppointmentID);
          } else {
            actions = '<span class="text-muted small">—</span>';
          }
        } else {
          if (canMutate(a)) {
            actions =
              '<button type="button" class="btn btn-sm btn-outline-rootz me-1" data-action="reschedule" data-id="' +
              a.AppointmentID +
              '">Reschedule</button>' +
              '<button type="button" class="btn btn-sm btn-outline-danger" data-action="cancel" data-id="' +
              a.AppointmentID +
              '">Cancel</button>';
          }
          if (isStaff && a.Status === "Pending") {
            actions +=
              '<button type="button" class="btn btn-sm btn-rootz ms-1" data-action="confirm" data-id="' +
              a.AppointmentID +
              '">Confirm</button>';
          }
          if (isStaff && a.Status === "Confirmed") {
            actions +=
              '<button type="button" class="btn btn-sm btn-outline-rootz ms-1" data-action="products" data-id="' +
              a.AppointmentID +
              '">Products</button>' +
              '<button type="button" class="btn btn-sm btn-rootz ms-1" data-action="complete" data-id="' +
              a.AppointmentID +
              '">Complete</button>';
            if (String(a.AppointmentDate || "").slice(0, 10) <= todayYmd()) {
              actions +=
                '<button type="button" class="btn btn-sm btn-outline-secondary ms-1" data-action="noshow" data-id="' +
                a.AppointmentID +
                '">No-show</button>';
            }
          }
          if (!actions) {
            actions = '<span class="text-muted small">—</span>';
          }
        }
        return (
          "<tr>" +
          "<td>" +
          formatWhen(a.AppointmentDate, a.AppointmentTime) +
          "</td>" +
          "<td>" +
          (customer ? customer.FirstName + " " + customer.LastName : a.CustomerID) +
          "</td>" +
          "<td>" +
          (service ? service.ServiceName : a.ServiceID) +
          "</td>" +
          "<td>" +
          (a.HairLength || "—") +
          "</td>" +
          "<td>" +
          (staff ? staff.FirstName + " " + staff.LastName : a.StaffID) +
          "</td>" +
          "<td>" +
          (a.Status === "Completed"
            ? completedStatusCell(a.Status, a.AppointmentID)
            : '<span class="' + statusClass(a.Status) + '">' + a.Status + "</span>") +
          "</td>" +
          '<td class="text-end text-nowrap">' +
          actions +
          "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toYmd(year, monthIndex, day) {
    return year + "-" + pad2(monthIndex + 1) + "-" + pad2(day);
  }

  function todayYmd() {
    var now = new Date();
    return toYmd(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function selectedServiceDuration() {
    var service = maps.services[$("apptService").value];
    return service ? Number(service.Duration) : 60;
  }

  function resetCalendarMonth() {
    var now = new Date();
    calCursor.year = now.getFullYear();
    calCursor.month = now.getMonth();
  }

  function updateServiceHint() {
    var service = maps.services[$("apptService").value];
    $("apptServiceHint").textContent = service
      ? service.Duration + " min · R" + Number(service.Price).toFixed(2)
      : "";
    refreshBookingCalendar();
  }

  function refreshBookingCalendar() {
    var grid = $("apptCalendarGrid");
    var label = $("calMonthLabel");
    if (!grid || !label) return;

    var year = calCursor.year;
    var month = calCursor.month;
    var today = todayYmd();
    var selected = $("apptDate").value;
    var duration = selectedServiceDuration();
    var monthNames = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];
    label.textContent = monthNames[month] + " " + year;

    var first = new Date(year, month, 1);
    var daysInMonth = new Date(year, month + 1, 0).getDate();
    var startPad = first.getDay();
    var html = "";
    var i;
    for (i = 0; i < startPad; i++) {
      html += '<span class="booking-cal-day is-outside"></span>';
    }
    for (var day = 1; day <= daysInMonth; day++) {
      var ymd = toYmd(year, month, day);
      var isPast = ymd < today;
      var isBooked = !isPast && RootzData.isDateFullyBooked(
        cache.appointments,
        cache.staff,
        ymd,
        duration
      );
      var classes = ["booking-cal-day"];
      var title = "";
      var disabled = false;
      if (isPast) {
        classes.push("is-past");
        disabled = true;
      } else if (isBooked) {
        classes.push("is-booked");
        disabled = true;
        title = "Fully booked — no availability.";
      } else {
        classes.push("is-available");
      }
      if (ymd === today) classes.push("is-today");
      if (ymd === selected) classes.push("is-selected");
      html +=
        '<span class="booking-cal-day-wrap"' +
        (title ? ' title="' + title + '"' : "") +
        ">" +
        '<button type="button" class="' +
        classes.join(" ") +
        '" data-date="' +
        ymd +
        '"' +
        (disabled ? " disabled" : "") +
        (title ? ' title="' + title + '"' : "") +
        ">" +
        day +
        "</button></span>";
    }
    grid.innerHTML = html;

    if (selected && (selected < today || RootzData.isDateFullyBooked(
      cache.appointments,
      cache.staff,
      selected,
      duration
    ))) {
      $("apptDate").value = "";
      grid.querySelectorAll(".is-selected").forEach(function (btn) {
        btn.classList.remove("is-selected");
      });
    }
  }

  async function refreshUsageIndex() {
    var txns = [];
    var lines = [];
    try {
      var packedUsage = await Promise.all([
        RootzData.getTransactions(),
        RootzData.getInventoryTransactions(),
      ]);
      txns = packedUsage[0];
      lines = packedUsage[1];
    } catch (err) {
      console.error("refreshUsageIndex failed", err);
    }
    var txnById = {};
    (txns || []).forEach(function (txn) {
      txnById[String(txn.TransactionID)] = txn;
    });
    cache.usageByAppointment = {};
    (lines || []).forEach(function (line) {
      var txn = txnById[String(line.TransactionID)];
      if (!txn || !txn.AppointmentID) return;
      var key = String(txn.AppointmentID);
      if (!cache.usageByAppointment[key]) cache.usageByAppointment[key] = [];
      var product = maps.products && maps.products[line.ProductID || line.InventoryID];
      cache.usageByAppointment[key].push({
        ProductID: line.ProductID || line.InventoryID,
        InventoryID: line.ProductID || line.InventoryID,
        TransactionID: line.TransactionID,
        Quantity: line.Quantity,
        UnitPrice: line.UnitPrice,
        ProductName: product ? product.ProductName : line.InventoryID,
      });
    });
  }

  function usageRowsHtml(appointmentId) {
    var rows = cache.usageByAppointment[String(appointmentId)] || [];
    if (!rows.length) {
      return '<p class="empty-note mb-0">No inventory transactions recorded for this booking yet.</p>';
    }
    return (
      '<ul class="mb-0 ps-3">' +
      rows
        .map(function (row) {
          return (
            "<li>" +
            row.ProductName +
            " × " +
            row.Quantity +
            " @ R" +
            Number(row.UnitPrice || 0).toFixed(2) +
            "</li>"
          );
        })
        .join("") +
      "</ul>"
    );
  }

  function addProductUsageRow(selectedId, qty) {
    var host = $("productUsageRows");
    var options = cache.products
      .filter(function (p) {
        return p.IsActive !== false;
      })
      .map(function (p) {
        var sel = String(p.ProductID) === String(selectedId) ? " selected" : "";
        return (
          '<option value="' +
          p.ProductID +
          '"' +
          sel +
          ">" +
          p.ProductName +
          "</option>"
        );
      })
      .join("");
    var wrap = document.createElement("div");
    wrap.className = "row g-2 align-items-end product-usage-row mb-2";
    wrap.innerHTML =
      '<div class="col-sm-7"><label class="form-label">Product</label><select class="form-select product-usage-id"><option value="">Select a product</option>' +
      options +
      '</select></div><div class="col-sm-3"><label class="form-label">Qty</label><input class="form-control product-usage-qty" type="number" min="1" step="1" value="' +
      (qty || 1) +
      '" /></div><div class="col-sm-2"><button type="button" class="btn btn-outline-secondary w-100" data-remove-usage>Remove</button></div>';
    host.appendChild(wrap);
  }

  function collectProductUsages() {
    var rows = document.querySelectorAll("#productUsageRows .product-usage-row");
    var items = [];
    rows.forEach(function (row) {
      var id = row.querySelector(".product-usage-id").value;
      var qty = Number(row.querySelector(".product-usage-qty").value);
      if (id && qty > 0) items.push({ ProductID: id, Quantity: qty });
    });
    return items;
  }

  function openProducts(id, completeAfter) {
    var appt = appointmentById(id);
    if (!appt) {
      console.error("openProducts: appointment not found", { id: id, idType: typeof id });
      return;
    }
    setError("productsError", "");
    $("productsId").value = id;
    $("productsCompleteAfter").value = completeAfter ? "1" : "";
    var customer = customerById(appt.CustomerID);
    $("productsSummary").textContent =
      (customer ? customer.FirstName + " " + customer.LastName : appt.CustomerID) +
      " · " +
      formatWhen(appt.AppointmentDate, appt.AppointmentTime);
    $("recordedUsageList").innerHTML = usageRowsHtml(id);
    $("productUsageRows").innerHTML = "";
    addProductUsageRow();
    $("btnSaveProducts").textContent = completeAfter
      ? "Record products & complete"
      : "Record products used";
    modalProducts.show();
  }

  async function refreshAppointments() {
    cache.appointments = await RootzData.getAppointments();
    await Promise.all([refreshUsageIndex(), refreshPaymentIndex()]);
    renderTable();
    if (window.RootzBookingWizard) RootzBookingWizard.refreshCalendar();
  }

  async function hasStaffConflict(staffId, date, time, duration, ignoreId) {
    if (window.RootzBookingWizard) {
      return RootzBookingWizard.hasStaffConflict(staffId, date, time, duration, ignoreId);
    }
    var result = await RootzData.checkAppointmentConflict(staffId, date, time, duration);
    var conflicts = (result.conflicts || []).filter(function (item) {
      return item.AppointmentID !== ignoreId;
    });
    if (result.hasConflict && conflicts.length) {
      return "This stylist is already booked at that time.";
    }
    return "";
  }

  function syncHairLength(lengthLabel, fromQuick) {
    var cards = document.querySelectorAll(".hair-card");
    var quickBtns = document.querySelectorAll(".hair-quick");
    var selectedCard = null;
    cards.forEach(function (card) {
      if (card.getAttribute("data-length") === lengthLabel) selectedCard = card;
    });
    if (!selectedCard && fromQuick && QUICK_DEFAULT[fromQuick]) {
      lengthLabel = QUICK_DEFAULT[fromQuick];
      cards.forEach(function (card) {
        if (card.getAttribute("data-length") === lengthLabel) selectedCard = card;
      });
    }
    if (!selectedCard) return;
    var quick = selectedCard.getAttribute("data-quick");
    $("apptHairLength").value = selectedCard.getAttribute("data-length");
    cards.forEach(function (card) {
      var sameQuick = card.getAttribute("data-quick") === quick;
      card.classList.toggle("is-selected", card === selectedCard);
      card.classList.toggle("in-range", sameQuick);
    });
    quickBtns.forEach(function (btn) {
      btn.classList.toggle("is-selected", btn.getAttribute("data-quick") === quick);
    });
  }

  function goToStep(step) {
    wizardStep = step;
    document.querySelectorAll(".wizard-pane").forEach(function (pane) {
      pane.classList.toggle("d-none", Number(pane.getAttribute("data-pane")) !== step);
    });
    document.querySelectorAll(".wizard-step").forEach(function (el, index) {
      var n = index + 1;
      el.classList.toggle("is-active", n === step);
      el.classList.toggle("is-done", n < step);
    });
    $("btnWizardBack").classList.toggle("d-none", step === 1);
    $("btnWizardNext").classList.toggle("d-none", step === 4);
    $("btnSaveAppointment").classList.toggle("d-none", step !== 4);
    if (step === 2) refreshBookingCalendar();
    if (step === 3) refreshClientInfo();
    if (step === 4) fillConfirmation();
  }

  function isWalkInSelected() {
    return $("apptCustomer") && $("apptCustomer").value === "__walkin__";
  }

  function normalizePhone(value) {
    return String(value || "").replace(/\D/g, "");
  }

  function refreshClientInfo() {
    var walkin = $("walkinFields");
    var preview = $("clientInfoPreview");
    if (isWalkInSelected()) {
      if (walkin) walkin.classList.remove("d-none");
      if (preview) preview.classList.add("d-none");
      return;
    }
    if (walkin) walkin.classList.add("d-none");
    if (preview) preview.classList.remove("d-none");
    var customer = customerById($("apptCustomer").value);
    if (!customer) {
      $("infoName").textContent = "—";
      $("infoEmail").textContent = "—";
      $("infoPhone").textContent = "—";
      return;
    }
    $("infoName").textContent = customer.FirstName + " " + customer.LastName;
    $("infoEmail").textContent = customer.Email;
    $("infoPhone").textContent = customer.Phone;
  }

  function fillConfirmation() {
    var customer = customerById($("apptCustomer").value);
    var staff = maps.staff[$("apptStaff").value];
    var service = maps.services[$("apptService").value];
    var rows = [
      ["Hair length", $("apptHairLength").value || "—"],
      ["Service", service ? service.ServiceName + " (" + service.Duration + " min)" : "—"],
      ["Date & time", $("apptDate").value && $("apptTime").value ? formatWhen($("apptDate").value, $("apptTime").value) : "—"],
      ["Stylist", staff ? staff.FirstName + " " + staff.LastName : "—"],
      [
        "Client",
        isWalkInSelected()
          ? ($("walkinFirst").value.trim() + " " + $("walkinLast").value.trim()).trim() || "New walk-in"
          : customer
            ? customer.FirstName + " " + customer.LastName
            : "—",
      ],
      [
        "Contact",
        isWalkInSelected()
          ? normalizePhone($("walkinPhone").value) + " · " + $("walkinEmail").value.trim()
          : customer
            ? customer.Phone + " · " + customer.Email
            : "—",
      ],
      ["Notes", $("apptNotes").value || "None"],
    ];
    $("confirmSummary").innerHTML = rows
      .map(function (row) {
        return "<dt>" + row[0] + "</dt><dd>" + row[1] + "</dd>";
      })
      .join("");
  }

  function validateStep(step) {
    setError("appointmentError", "");
    if (step === 1) {
      if (!$("apptHairLength").value) {
        setError("appointmentError", "Select a hair length to continue.");
        return false;
      }
      if (!$("apptService").value) {
        setError("appointmentError", "Select a service to continue.");
        return false;
      }
    }
    if (step === 2) {
      if (!$("apptStaff").value || !$("apptDate").value || !$("apptTime").value) {
        setError("appointmentError", "Choose a stylist, date and time.");
        return false;
      }
      if ($("apptDate").value < todayYmd()) {
        setError("appointmentError", "Choose a date that is today or later.");
        return false;
      }
      if (RootzData.isDateFullyBooked(
        cache.appointments,
        cache.staff,
        $("apptDate").value,
        selectedServiceDuration()
      )) {
        setError("appointmentError", "Fully booked — no availability.");
        return false;
      }
    }
    if (step === 3) {
      if (!$("apptCustomer").value) {
        setError("appointmentError", "Select a client.");
        return false;
      }
      if (isWalkInSelected()) {
        if (
          !$("walkinFirst").value.trim() ||
          !$("walkinLast").value.trim() ||
          !$("walkinEmail").value.trim() ||
          !normalizePhone($("walkinPhone").value)
        ) {
          setError("appointmentError", "Enter the walk-in client's name, email and phone.");
          return false;
        }
      }
    }
    return true;
  }

  function openNewModal() {
    setError("appointmentError", "");
    $("formAppointment").reset();
    $("apptNotes").value = "";
    $("apptHairLength").value = "";
    document.querySelectorAll(".hair-card, .hair-quick").forEach(function (el) {
      el.classList.remove("is-selected", "in-range");
    });
    if (cache.user.Role === "Client") {
      $("apptCustomer").value = cache.user.CustomerID;
      $("apptCustomer").disabled = true;
    } else if ($("walkinFirst")) {
      $("walkinFirst").value = "";
      $("walkinLast").value = "";
      $("walkinEmail").value = "";
      $("walkinPhone").value = "";
    }
    resetCalendarMonth();
    updateServiceHint();
    goToStep(1);
    modalAppointment.show();
  }

  function openReschedule(id) {
    var appt = appointmentById(id);
    if (!appt || !ownsAppointment(appt)) {
      console.error("openReschedule: no matching appointment or not owned", {
        id: id,
        idType: typeof id,
        found: !!appt,
      });
      return;
    }
    setError("rescheduleError", "");
    $("rescheduleId").value = id;
    $("rescheduleDate").min = todayYmd();
    $("rescheduleDate").value = appt.AppointmentDate;
    $("rescheduleTime").value = appt.AppointmentTime;
    $("rescheduleStaff").value = appt.StaffID;
    var customer = maps.customers[appt.CustomerID];
    var service = maps.services[appt.ServiceID];
    $("rescheduleSummary").textContent =
      (customer ? customer.FirstName + " " + customer.LastName : "") +
      (service ? " · " + service.ServiceName : "") +
      " · currently " +
      formatWhen(appt.AppointmentDate, appt.AppointmentTime);
    modalReschedule.show();
  }

  function openCancel(id) {
    var appt = appointmentById(id);
    if (!appt || !ownsAppointment(appt)) {
      console.error("openCancel: no matching appointment or not owned", {
        id: id,
        idType: typeof id,
        found: !!appt,
      });
      return;
    }
    setError("cancelError", "");
    $("cancelId").value = id;
    $("cancelReason").value = "";
    var customer = maps.customers[appt.CustomerID];
    $("cancelSummary").textContent =
      "Cancel " +
      formatWhen(appt.AppointmentDate, appt.AppointmentTime) +
      (customer ? " for " + customer.FirstName + " " + customer.LastName : "") +
      "?";

    var hours = hoursUntil(appt.AppointmentDate, appt.AppointmentTime);
    var warn = $("cancelFeeWarning");
    var btn = $("btnConfirmCancel");
    if (hours < NOTICE_HOURS) {
      warn.classList.remove("d-none");
      warn.textContent =
        "This booking is under 12 hours away" +
        (hours > 0 ? " (" + Math.max(0, hours).toFixed(1) + " hours left)" : " (already started)") +
        ". Cancelling now flags a R" +
        LATE_FEE +
        " late-cancellation fee.";
      btn.textContent = "Cancel anyway (fee applies)";
    } else {
      warn.classList.add("d-none");
      warn.textContent = "";
      btn.textContent = "Cancel appointment";
    }
    modalCancel.show();
  }

  async function onCreate(event) {
    event.preventDefault();
    setError("appointmentError", "");
    var customerId =
      cache.user.Role === "Client" ? cache.user.CustomerID : $("apptCustomer").value;
    var serviceId = $("apptService").value;
    var staffId = $("apptStaff").value;
    var date = $("apptDate").value;
    var time = $("apptTime").value;
    var service = maps.services[serviceId];
    var duration = service ? Number(service.Duration) : 60;

    console.log("onCreate submitting appointment", {
      CustomerID: customerId,
      CustomerIDType: typeof customerId,
      selectValue: $("apptCustomer").value,
    });

    try {
      var hairLength = "";
      var notes = "";
      try {
        hairLength = $("apptHairLength") ? $("apptHairLength").value : "";
        notes = $("apptNotes") ? $("apptNotes").value : "";
      } catch (fieldErr) {
        console.error("onCreate HairLength/Notes read failed", fieldErr);
      }

      var conflict = await hasStaffConflict(staffId, date, time, duration, null);
      if (conflict) {
        setError("appointmentError", conflict);
        return;
      }

      await RootzLayout.withBusy($("btnSaveAppointment"), async function () {
        if (cache.user.Role !== "Client" && isWalkInSelected()) {
          var createdClient = await RootzData.createCustomer({
            FirstName: $("walkinFirst").value.trim(),
            LastName: $("walkinLast").value.trim(),
            Email: $("walkinEmail").value.trim(),
            Phone: normalizePhone($("walkinPhone").value),
          });
          customerId = createdClient.CustomerID;
          cache.customers.push(createdClient);
          maps.customers[createdClient.CustomerID] = createdClient;
          var opt = document.createElement("option");
          opt.value = createdClient.CustomerID;
          opt.textContent = createdClient.FirstName + " " + createdClient.LastName;
          $("apptCustomer").appendChild(opt);
        }
        var booked = await RootzData.createAppointment({
          CustomerID: customerId,
          ServiceID: serviceId,
          StaffID: staffId,
          AppointmentDate: date,
          AppointmentTime: time,
          Duration: duration,
          Notes: notes,
          HairLength: hairLength,
          Status: "Pending",
        });
        modalAppointment.hide();
        await refreshAppointments();
        showAlert(
          booked && booked.FirstClientAccountCreated
            ? "Appointment booked. A client profile was created. Set up their login from User Accounts when ready."
            : "Appointment booked. A 24-hour reminder was logged.",
          "success"
        );
      }, "Processing...");
    } catch (err) {
      setError("appointmentError", err.message || String(err));
    }
  }

  async function onReschedule(event) {
    event.preventDefault();
    setError("rescheduleError", "");
    var id = $("rescheduleId").value;
    var appt = appointmentById(id);
    if (!appt) {
      console.error("onReschedule: appointment not found", { id: id, idType: typeof id });
      return;
    }
    var staffId = $("rescheduleStaff").value;
    var date = $("rescheduleDate").value;
    var time = $("rescheduleTime").value;
    var duration = durationOf(appt);

    try {
      var conflict = await hasStaffConflict(staffId, date, time, duration, id);
      if (conflict) {
        setError("rescheduleError", conflict);
        return;
      }
      await RootzLayout.withBusy(RootzLayout.submitButton(event), async function () {
        await RootzData.updateAppointment(id, {
          StaffID: staffId,
          AppointmentDate: date,
          AppointmentTime: time,
        });
        modalReschedule.hide();
        await refreshAppointments();
        showAlert("Appointment rescheduled.", "success");
      }, "Processing...");
    } catch (err) {
      setError("rescheduleError", err.message || String(err));
    }
  }

  async function onCancel(event) {
    event.preventDefault();
    setError("cancelError", "");
    var id = $("cancelId").value;
    try {
      await RootzLayout.withBusy($("btnConfirmCancel"), async function () {
        var result = await RootzData.cancelAppointment(id, $("cancelReason").value);
        modalCancel.hide();
        await refreshAppointments();
        if (result.CancellationFeeApplied) {
          showAlert(
            "Appointment cancelled. A late-cancellation fee of R" +
              result.CancellationFeeAmount +
              " has been flagged.",
            "warning"
          );
        } else {
          showAlert("Appointment cancelled with more than 12 hours’ notice. No fee.", "success");
        }
      }, "Processing...");
    } catch (err) {
      setError("cancelError", err.message || String(err));
    }
  }

  async function onConfirmStatus(id) {
    try {
      await RootzData.updateAppointment(id, { Status: "Confirmed" });
      await refreshAppointments();
      showAlert("Appointment confirmed. A confirmation notification was logged.", "success");
    } catch (err) {
      showAlert(err.message || String(err), "danger");
    }
  }

  async function onCompleteStatus(id) {
    try {
      await RootzData.updateAppointment(id, { Status: "Completed" });
      await refreshAppointments();
      showAlert("Appointment completed. Use Take payment to check out.", "success");
    } catch (err) {
      showAlert(err.message || String(err), "danger");
    }
  }

  async function onNoShowStatus(id) {
    if (
      !window.confirm(
        "Mark this appointment as No-show? The time slot will be released."
      )
    ) {
      return;
    }
    try {
      await RootzData.updateAppointment(id, { Status: "No-show" });
      await refreshAppointments();
      showAlert("Marked as no-show. The slot is available again.", "warning");
    } catch (err) {
      showAlert(err.message || String(err), "danger");
    }
  }

  async function onSaveProducts(event) {
    event.preventDefault();
    setError("productsError", "");
    var id = $("productsId").value;
    var usages = collectProductUsages();
    var completeAfter = $("productsCompleteAfter").value === "1";
    try {
      await RootzLayout.withBusy($("btnSaveProducts"), async function () {
        if (usages.length) {
          await RootzData.recordAppointmentProductUsage(id, usages);
        } else if (!completeAfter) {
          setError("productsError", "Add at least one product, or close this dialog.");
          return;
        }
        if (completeAfter) {
          await RootzData.updateAppointment(id, { Status: "Completed" });
        }
        modalProducts.hide();
        await refreshAppointments();
        showAlert(
          completeAfter
            ? "Service completed. Products used were recorded and stock was deducted."
            : "Products used were recorded and stock was deducted.",
          "success"
        );
      }, "Processing...");
    } catch (err) {
      setError("productsError", err.message || String(err));
    }
  }

  function listen(id, event, handler) {
    var el = $(id);
    if (!el) {
      console.error("appointments: cannot attach listener, missing element", id);
      return;
    }
    el.addEventListener(event, handler);
  }

  function bindUiListenersAfterRender() {
    if (uiListenersBound) {
      console.log("appointments: UI listeners already attached");
      return;
    }
    listen("filterStatus", "change", renderTable);
    listen("btnNewAppointment", "click", function () {
      RootzBookingWizard.open();
    });
    listen("formReschedule", "submit", onReschedule);
    listen("formCancel", "submit", onCancel);
    listen("formProducts", "submit", onSaveProducts);
    listen("btnAddProductUsage", "click", function () {
      addProductUsageRow();
    });
    listen("productUsageRows", "click", function (event) {
      var btn = event.target.closest("[data-remove-usage]");
      if (!btn) return;
      var row = btn.closest(".product-usage-row");
      if (row) row.remove();
    });
    listen("appointmentsBody", "click", function (event) {
      var btn = event.target.closest("[data-action]");
      if (!btn) return;
      var id = btn.getAttribute("data-id");
      var action = btn.getAttribute("data-action");
      console.log("appointments row action", { action: action, id: id, idType: typeof id });
      if (action === "reschedule") openReschedule(id);
      if (action === "cancel") openCancel(id);
      if (action === "products") openProducts(id, false);
      if (action === "confirm") onConfirmStatus(id);
      if (action === "complete") onCompleteStatus(id);
      if (action === "noshow") onNoShowStatus(id);
      if (action === "pay") {
        window.location.href = "checkout.html?appointmentId=" + encodeURIComponent(id);
      }
    });
    uiListenersBound = true;
    console.log("appointments: row action and form listeners attached after list render");
  }

  document.addEventListener("DOMContentLoaded", function () {
    RootzLayout.init(["Owner", "Assistant", "Client"])
      .then(async function (user) {
        try {
          if (!user) return;
          cache.user = user;

          modalAppointment = new bootstrap.Modal($("modalAppointment"));
          modalReschedule = new bootstrap.Modal($("modalReschedule"));
          modalCancel = new bootstrap.Modal($("modalCancel"));
          modalProducts = new bootstrap.Modal($("modalProducts"));

          var boot = await Promise.all([
            RootzData.getCustomers(),
            RootzData.getStaff(),
            RootzData.getServices(),
            RootzData.getInventory(),
          ]);
          cache.customers = boot[0];
          cache.staff = boot[1];
          cache.services = boot[2];
          cache.products = boot[3];
          try {
            cache.appointments = await RootzData.getAppointments();
          } catch (listErr) {
            console.error("appointments list fetch failed", {
              message: listErr && listErr.message,
              stack: listErr && listErr.stack,
              error: listErr,
            });
            throw listErr;
          }
          try {
            (cache.products || []).forEach(function (p) {
              maps.products[p.ProductID] = p;
            });
          } catch (prodErr) {
            console.error("inventory product map failed", prodErr);
          }
          try {
            await refreshUsageIndex();
          } catch (usageErr) {
            console.error("INVENTORYTRANSACTION usage index failed", usageErr);
          }
          try {
            await refreshPaymentIndex();
          } catch (payErr) {
            console.error("TRANSACTION payment index failed", payErr);
          }

          cache.customers.forEach(function (c) {
            maps.customers[c.CustomerID] = c;
          });
          cache.staff.forEach(function (s) {
            maps.staff[s.StaffID] = s;
          });
          cache.services.forEach(function (s) {
            maps.services[s.ServiceID] = s;
          });

          var activeCustomers = cache.customers.filter(function (c) {
            if (user.Role === "Client") return String(c.CustomerID) === String(user.CustomerID);
            return c.IsActive !== false;
          });
          var activeStaff = cache.staff.filter(function (s) {
            return s.IsActive;
          });
          var activeServices = cache.services.filter(function (s) {
            return s.IsActive;
          });

          fillSelect(
            $("apptCustomer"),
            activeCustomers,
            function (c) {
              return c.CustomerID;
            },
            function (c) {
              return c.FirstName + " " + c.LastName;
            }
          );
          if (user.Role !== "Client" && $("apptCustomer")) {
            var walkinOpt = document.createElement("option");
            walkinOpt.value = "__walkin__";
            walkinOpt.textContent = "+ New walk-in client";
            $("apptCustomer").insertBefore(walkinOpt, $("apptCustomer").firstChild);
          }
          fillSelect(
            $("apptService"),
            activeServices,
            function (s) {
              return s.ServiceID;
            },
            function (s) {
              return s.ServiceName;
            }
          );
          fillSelect(
            $("apptStaff"),
            activeStaff,
            function (s) {
              return s.StaffID;
            },
            function (s) {
              return s.FirstName + " " + s.LastName + " (" + s.Role + ")";
            }
          );
          fillSelect(
            $("rescheduleStaff"),
            activeStaff,
            function (s) {
              return s.StaffID;
            },
            function (s) {
              return s.FirstName + " " + s.LastName + " (" + s.Role + ")";
            }
          );

          if (user.Role === "Client") {
            $("apptCustomer").value = user.CustomerID;
            $("apptCustomer").disabled = true;
            if ($("customerFieldWrap")) $("customerFieldWrap").classList.add("d-none");
            var title = document.querySelector(".page-title");
            var subtitle = document.querySelector(".page-subtitle");
            if (title) title.textContent = "My Appointments";
            if (subtitle) {
              subtitle.textContent = "View and book your own salon appointments.";
            }
          }

          renderTable();
          try {
            if ($("rescheduleDate")) $("rescheduleDate").min = todayYmd();
            await RootzBookingWizard.init({
              mode: user.Role === "Client" ? "client" : "staff",
              cache: cache,
              maps: maps,
              onCreated: async function (booked) {
                await refreshAppointments();
                showAlert(
                  booked && booked.FirstClientAccountCreated
                    ? "Appointment booked. A client profile was created. Set up their login from User Accounts when ready."
                    : "Appointment booked. A 24-hour reminder was logged.",
                  "success"
                );
              },
            });
          } catch (calErr) {
            console.error("booking calendar init failed", calErr);
          }
        } catch (err) {
          console.error("appointments.js initialization failed", {
            message: err && err.message,
            stack: err && err.stack,
            name: err && err.name,
            error: err,
          });
          showAlert(err.message || "Could not load appointments.", "danger");
        } finally {
          RootzLayout.setPageLoading(false);
          try {
            bindUiListenersAfterRender();
          } catch (bindErr) {
            console.error("appointments: failed to attach row/form listeners after render", {
              message: bindErr && bindErr.message,
              stack: bindErr && bindErr.stack,
              error: bindErr,
            });
          }
          if (!pageshowBound && cache.user) {
            pageshowBound = true;
            window.addEventListener("pageshow", function () {
              if (!cache.user) return;
              refreshAppointments().catch(function (err) {
                console.error("appointments pageshow refresh failed", err);
              });
            });
          }
        }
      })
      .catch(function (err) {
        RootzLayout.setPageLoading(false);
        console.error("appointments.js RootzLayout.init failed", {
          message: err && err.message,
          stack: err && err.stack,
          error: err,
        });
        showAlert(err.message || "Could not load appointments.", "danger");
        try {
          bindUiListenersAfterRender();
        } catch (bindErr) {
          console.error("appointments: failed to attach listeners after layout error", bindErr);
        }
      });
  });
})();
