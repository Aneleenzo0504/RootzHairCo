(function () {
  "use strict";

  var cache = {
    bookings: [],
    customers: [],
    staff: [],
    services: [],
    products: [],
    appointments: [],
    transactions: [],
    inventoryTransactions: [],
    totals: {},
  };
  var maps = { customers: {}, staff: {}, services: {}, products: {}, appointments: {}, txns: {} };
  var cal = { year: new Date().getFullYear(), month: new Date().getMonth() };
  var modalWedding;
  var modalRefund;

  function $(id) {
    return document.getElementById(id);
  }

  function formatZar(amount) {
    return new Intl.NumberFormat("en-ZA", {
      style: "currency",
      currency: "ZAR",
      minimumFractionDigits: 2,
    }).format(Number(amount) || 0);
  }

  function statusClass(status) {
    return "badge-status " + String(status || "").toLowerCase().replace(/\s+/g, "-");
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

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function ymd(year, month, day) {
    return year + "-" + pad(month + 1) + "-" + pad(day);
  }

  function customerForWedding(w) {
    var appt = maps.appointments[w.AppointmentID];
    if (!appt) return null;
    return maps.customers[appt.CustomerID] || null;
  }

  function serviceOptionsHtml(selected) {
    return cache.services
      .filter(function (s) {
        return s.IsActive;
      })
      .map(function (s) {
        var sel = String(s.ServiceID) === String(selected) ? " selected" : "";
        return (
          '<option value="' +
          s.ServiceID +
          '"' +
          sel +
          ">" +
          s.ServiceName +
          " (" +
          formatZar(s.Price) +
          ")</option>"
        );
      })
      .join("");
  }

  function staffOptionsHtml(selected) {
    return cache.staff
      .filter(function (s) {
        return s.IsActive;
      })
      .map(function (s) {
        var sel = String(s.StaffID) === String(selected) ? " selected" : "";
        return (
          '<option value="' +
          s.StaffID +
          '"' +
          sel +
          ">" +
          s.FirstName +
          " " +
          s.LastName +
          " (" +
          s.Role +
          ")</option>"
        );
      })
      .join("");
  }

  function selectedProductIds() {
    var ids = [];
    document.querySelectorAll("#wedProducts input[type=checkbox]:checked").forEach(function (box) {
      ids.push(box.value);
    });
    return ids;
  }

  function collectSessions() {
    var rows = document.querySelectorAll("#wedSessionRows .wedding-session-row");
    var sessions = [];
    rows.forEach(function (row) {
      sessions.push({
        ServiceID: row.querySelector(".wed-session-service").value,
        StaffID: row.querySelector(".wed-session-staff").value,
        AppointmentDate: row.querySelector(".wed-session-date").value,
        AppointmentTime: row.querySelector(".wed-session-time").value,
      });
    });
    return sessions;
  }

  function calculateWeddingTotal() {
    var sessions = collectSessions();
    var servicesTotal = 0;
    sessions.forEach(function (slot) {
      var service = maps.services[slot.ServiceID];
      if (!service) {
        var i;
        for (i = 0; i < cache.services.length; i++) {
          if (String(cache.services[i].ServiceID) === String(slot.ServiceID)) {
            service = cache.services[i];
            break;
          }
        }
      }
      if (service) servicesTotal += Number(service.Price);
    });
    var productsTotal = 0;
    selectedProductIds().forEach(function (id) {
      var product = maps.products[id];
      if (!product) {
        var i;
        for (i = 0; i < cache.products.length; i++) {
          if (String(cache.products[i].ProductID) === String(id)) {
            product = cache.products[i];
            break;
          }
        }
      }
      if (product) productsTotal += Number(product.UnitPrice);
    });
    return {
      Total: servicesTotal + productsTotal,
      ServicesTotal: servicesTotal,
      ProductsTotal: productsTotal,
      SessionCount: sessions.length,
    };
  }

  function updateEstimate() {
    if (!$("wedEstimate")) return;
    var summary = calculateWeddingTotal();
    var deposit = Number($("wedDeposit").value) || 0;
    $("wedEstimate").textContent = formatZar(summary.Total);
    $("wedBalance").textContent = formatZar(Math.max(0, summary.Total - deposit));
    $("wedEstimateHint").textContent =
      summary.SessionCount +
      " session(s) · services " +
      formatZar(summary.ServicesTotal) +
      " · products " +
      formatZar(summary.ProductsTotal);
  }

  function todayYmd() {
    var now = new Date();
    return ymd(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function sessionDuration(row) {
    var serviceId = row.querySelector(".wed-session-service").value;
    var service = maps.services[serviceId];
    if (!service) {
      var i;
      for (i = 0; i < cache.services.length; i++) {
        if (String(cache.services[i].ServiceID) === String(serviceId)) {
          service = cache.services[i];
          break;
        }
      }
    }
    return service ? Number(service.Duration) || 60 : 60;
  }

  function isSessionDateBlocked(row, dateYmd) {
    if (!dateYmd || dateYmd < todayYmd()) return true;
    var staffId = row.querySelector(".wed-session-staff").value;
    if (!staffId) return false;
    return !RootzData.staffHasOpenSlot(
      cache.appointments,
      staffId,
      dateYmd,
      sessionDuration(row)
    );
  }

  function paintSessionCalendar(row) {
    var grid = row.querySelector(".wed-cal-grid");
    var label = row.querySelector(".wed-cal-label");
    var dateInput = row.querySelector(".wed-session-date");
    if (!grid || !label || !dateInput) return;

    var year = Number(row.getAttribute("data-cal-year"));
    var month = Number(row.getAttribute("data-cal-month"));
    if (isNaN(year) || isNaN(month)) {
      var basis = dateInput.value && dateInput.value >= todayYmd() ? dateInput.value : todayYmd();
      var parts = basis.split("-");
      year = Number(parts[0]);
      month = Number(parts[1]) - 1;
      row.setAttribute("data-cal-year", String(year));
      row.setAttribute("data-cal-month", String(month));
    }

    var today = todayYmd();
    var selected = dateInput.value;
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
      var key = ymd(year, month, day);
      var isPast = key < today;
      var isBooked = !isPast && isSessionDateBlocked(row, key);
      var classes = ["booking-cal-day"];
      var title = "";
      var disabled = false;
      if (isPast) {
        classes.push("is-past");
        disabled = true;
      } else if (isBooked) {
        classes.push("is-booked");
        disabled = true;
        title = "Fully booked — no availability for this stylist.";
      } else {
        classes.push("is-available");
      }
      if (key === today) classes.push("is-today");
      if (key === selected) classes.push("is-selected");
      html +=
        '<span class="booking-cal-day-wrap"' +
        (title ? ' title="' + title + '"' : "") +
        ">" +
        '<button type="button" class="' +
        classes.join(" ") +
        '" data-date="' +
        key +
        '"' +
        (disabled ? " disabled" : "") +
        (title ? ' title="' + title + '"' : "") +
        ">" +
        day +
        "</button></span>";
    }
    grid.innerHTML = html;

    if (selected && isSessionDateBlocked(row, selected)) {
      dateInput.value = "";
      grid.querySelectorAll(".is-selected").forEach(function (btn) {
        btn.classList.remove("is-selected");
      });
    }
  }

  function refreshAllSessionCalendars() {
    document.querySelectorAll("#wedSessionRows .wedding-session-row").forEach(function (row) {
      paintSessionCalendar(row);
    });
  }

  function shiftSessionCalendar(row, delta) {
    var year = Number(row.getAttribute("data-cal-year"));
    var month = Number(row.getAttribute("data-cal-month")) + delta;
    if (month < 0) {
      month = 11;
      year -= 1;
    } else if (month > 11) {
      month = 0;
      year += 1;
    }
    row.setAttribute("data-cal-year", String(year));
    row.setAttribute("data-cal-month", String(month));
    paintSessionCalendar(row);
  }

  function bindSessionRowCalendars() {
    document.querySelectorAll("#wedSessionRows .wedding-session-row").forEach(function (row) {
      var dateInput = row.querySelector(".wed-session-date");
      var seed = dateInput && dateInput.value && dateInput.value >= todayYmd() ? dateInput.value : todayYmd();
      var parts = seed.split("-");
      row.setAttribute("data-cal-year", String(Number(parts[0])));
      row.setAttribute("data-cal-month", String(Number(parts[1]) - 1));
      paintSessionCalendar(row);
    });
  }

  function renderSessionRows() {
    var host = $("wedSessionRows");
    if (!host) return;
    var count = Math.max(1, Number($("wedSessions").value) || 1);
    var weddingDate = $("wedDate").value || "";
    var existing = collectSessions();
    var html = "";
    var i;
    for (i = 0; i < count; i++) {
      var prev = existing[i] || {};
      var timeHour = 10 + i;
      if (timeHour > 16) timeHour = 16;
      var defaultTime = prev.AppointmentTime || pad(timeHour) + ":00";
      var defaultDate = prev.AppointmentDate || weddingDate;
      html +=
        '<div class="wedding-session-row mb-3">' +
        '<div class="row g-2 align-items-end">' +
        '<div class="col-md-4"><label class="form-label">Session ' +
        (i + 1) +
        ' service</label><select class="form-select wed-session-service" required>' +
        serviceOptionsHtml(prev.ServiceID) +
        "</select></div>" +
        '<div class="col-md-4"><label class="form-label">Stylist</label><select class="form-select wed-session-staff" required>' +
        staffOptionsHtml(prev.StaffID) +
        "</select></div>" +
        '<div class="col-md-4"><label class="form-label">Time</label><input class="form-control wed-session-time" type="time" required value="' +
        defaultTime +
        '" /></div>' +
        "</div>" +
        '<div class="mt-2"><label class="form-label">Date</label>' +
        '<input type="hidden" class="wed-session-date" required value="' +
        defaultDate +
        '" />' +
        '<div class="wed-session-cal booking-calendar">' +
        '<div class="booking-cal-nav">' +
        '<button type="button" class="booking-cal-nav-btn wed-cal-prev" aria-label="Previous month">&lsaquo;</button>' +
        '<span class="booking-cal-label wed-cal-label"></span>' +
        '<button type="button" class="booking-cal-nav-btn wed-cal-next" aria-label="Next month">&rsaquo;</button>' +
        "</div>" +
        '<div class="booking-cal-weekdays" aria-hidden="true">' +
        "<span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span>" +
        "<span>Thu</span><span>Fri</span><span>Sat</span>" +
        "</div>" +
        '<div class="booking-cal-grid wed-cal-grid"></div>' +
        "</div></div></div>";
    }
    host.innerHTML = html;
    bindSessionRowCalendars();
    updateEstimate();
  }

  function fillProducts() {
    $("wedProducts").innerHTML = cache.products
      .filter(function (p) {
        return p.IsActive !== false;
      })
      .map(function (p) {
        var zero = Number(p.StockLevel) <= 0;
        return (
          '<label class="check-item' +
          (zero ? " is-disabled" : "") +
          '"><input type="checkbox" value="' +
          p.ProductID +
          '"' +
          (zero ? " disabled" : "") +
          " /> " +
          p.ProductName +
          " <span>(" +
          formatZar(p.UnitPrice) +
          (zero ? " · out of stock" : "") +
          ")</span></label>"
        );
      })
      .join("");
    if (!$("wedProducts").innerHTML) {
      $("wedProducts").innerHTML = '<p class="small text-muted mb-0">No active products in INVENTORY.</p>';
    }
  }

  function sessionAppointmentsForBooking(w) {
    var primary = maps.appointments[w.AppointmentID];
    var customerId = primary && primary.CustomerID;
    var date = w.WeddingDate;
    return cache.appointments.filter(function (a) {
      if (!a.IsWedding) return false;
      if (String(a.AppointmentID) === String(w.AppointmentID)) return true;
      if (customerId && String(a.CustomerID) === String(customerId)) {
        if (String(a.AppointmentDate) === String(date)) return true;
        if (a.Notes && String(a.Notes).indexOf("WeddingDate=" + date) !== -1) return true;
      }
      return false;
    });
  }

  function productLinesForBooking(w) {
    var appts = sessionAppointmentsForBooking(w);
    var apptIds = {};
    appts.forEach(function (a) {
      apptIds[String(a.AppointmentID)] = true;
    });
    var txnIds = {};
    cache.transactions.forEach(function (txn) {
      if (!apptIds[String(txn.AppointmentID)]) return;
      if (
        Number(txn.DiscountAmount || 0) > 0 &&
        Math.abs(Number(txn.DiscountAmount) - Number(txn.Amount)) < 0.001
      ) {
        return;
      }
      txnIds[String(txn.TransactionID)] = true;
    });
    var lines = [];
    cache.inventoryTransactions.forEach(function (line) {
      if (!txnIds[String(line.TransactionID)]) return;
      var productId = line.ProductID || line.InventoryID;
      var product = maps.products[productId];
      if (!product) {
        var i;
        for (i = 0; i < cache.products.length; i++) {
          if (String(cache.products[i].ProductID) === String(productId)) {
            product = cache.products[i];
            break;
          }
        }
      }
      lines.push({
        ProductID: productId,
        Quantity: Number(line.Quantity),
        UnitPrice: Number(line.UnitPrice),
        ProductName: product ? product.ProductName : productId,
        LineTotal: Number(line.UnitPrice) * Number(line.Quantity),
      });
    });
    return lines;
  }

  function liveTotalForBooking(w) {
    var appts = sessionAppointmentsForBooking(w);
    var servicesTotal = 0;
    appts.forEach(function (a) {
      var service = maps.services[a.ServiceID];
      if (!service) {
        var i;
        for (i = 0; i < cache.services.length; i++) {
          if (String(cache.services[i].ServiceID) === String(a.ServiceID)) {
            service = cache.services[i];
            break;
          }
        }
      }
      if (service) servicesTotal += Number(service.Price);
    });
    var productsTotal = 0;
    productLinesForBooking(w).forEach(function (line) {
      productsTotal += line.LineTotal;
    });
    return {
      Total: servicesTotal + productsTotal,
      ServicesTotal: servicesTotal,
      ProductsTotal: productsTotal,
      SessionCount: appts.length || Number(w.NumberOfSessions) || 0,
      ProductLines: productLinesForBooking(w),
    };
  }

  function depositTxnForBooking(w) {
    var found = null;
    cache.transactions.forEach(function (txn) {
      if (String(txn.AppointmentID) !== String(w.AppointmentID)) return;
      if (String(txn.PaymentMethod || "").toLowerCase() === "loyalty") return;
      if (
        Number(txn.DiscountAmount || 0) > 0 &&
        Math.abs(Number(txn.DiscountAmount) - Number(txn.Amount)) < 0.001
      ) {
        return;
      }
      if (String(txn.PaymentMethod || "").toLowerCase() === "stock purchase") return;
      found = txn;
    });
    return found;
  }

  function refundTxnForBooking(w) {
    var found = null;
    cache.transactions.forEach(function (txn) {
      if (String(txn.AppointmentID) !== String(w.AppointmentID)) return;
      if (
        Number(txn.DiscountAmount || 0) > 0 &&
        Math.abs(Number(txn.DiscountAmount) - Number(txn.Amount)) < 0.001
      ) {
        found = txn;
      }
    });
    return found;
  }

  function bookingsByDate() {
    var map = {};
    cache.bookings.forEach(function (w) {
      if (w.WeddingStatus === "Cancelled") return;
      if (!map[w.WeddingDate]) map[w.WeddingDate] = [];
      map[w.WeddingDate].push(w);
    });
    return map;
  }

  function renderCalendar() {
    $("calTitle").textContent = new Date(cal.year, cal.month, 1).toLocaleDateString("en-ZA", {
      month: "long",
      year: "numeric",
    });
    var first = new Date(cal.year, cal.month, 1);
    var start = first.getDay();
    var daysInMonth = new Date(cal.year, cal.month + 1, 0).getDate();
    var byDate = bookingsByDate();
    var html = "";
    var i;
    for (i = 0; i < start; i++) html += '<div class="cal-cell is-empty"></div>';
    for (i = 1; i <= daysInMonth; i++) {
      var key = ymd(cal.year, cal.month, i);
      var hits = byDate[key] || [];
      var cls = "cal-cell" + (hits.length ? " has-wedding" : "");
      var names = hits
        .map(function (w) {
          var c = customerForWedding(w);
          return c ? c.FirstName : "";
        })
        .join(", ");
      html +=
        '<div class="' +
        cls +
        '" title="' +
        (names || "") +
        '"><span class="cal-day">' +
        i +
        "</span>" +
        (hits.length ? '<span class="cal-dot"></span>' : "") +
        (names ? '<span class="cal-names">' + names + "</span>" : "") +
        "</div>";
    }
    $("calGrid").innerHTML = html;
  }

  function renderTable() {
    var tbody = $("weddingsBody");
    var rows = cache.bookings.slice().sort(function (a, b) {
      return String(a.WeddingDate).localeCompare(String(b.WeddingDate));
    });
    if (!rows.length) {
      tbody.innerHTML = RootzLayout.emptyRow(7, {
        icon: "gem",
        title: "No wedding bookings",
        message: "Create a wedding booking to schedule sessions and take a deposit.",
        action: "new-wedding",
        actionLabel: "New Wedding Booking",
      });
      return;
    }
    tbody.innerHTML = rows
      .map(function (w) {
        var customer = customerForWedding(w);
        var summary = liveTotalForBooking(w);
        var refunded = !!refundTxnForBooking(w);
        var depositTxn = depositTxnForBooking(w);
        var depositNote = formatZar(w.DepositAmount);
        if (depositTxn) depositNote += " · " + depositTxn.PaymentMethod;
        if (refunded) depositNote += " · refunded";
        var productNote = summary.ProductLines.length
          ? summary.ProductLines
              .map(function (line) {
                return line.ProductName + " × " + line.Quantity;
              })
              .join(", ")
          : "None";
        var due =
          depositTxn &&
          (depositTxn.PaymentStatus === "Partial" || depositTxn.PaymentStatus === "Unpaid");
        var settleBtn = due
          ? '<a class="btn btn-sm btn-rootz me-1" href="checkout.html?appointmentId=' +
            encodeURIComponent(w.AppointmentID) +
            '">Collect balance</a>'
          : "";
        var refundBtn = refunded
          ? '<span class="small text-muted">Refunded</span>'
          : '<button type="button" class="btn btn-sm btn-outline-rootz" data-action="refund" data-id="' +
            w.WeddingBookingID +
            '">Process Refund</button>';
        refundBtn = settleBtn + refundBtn;
        return (
          "<tr>" +
          "<td>" +
          w.WeddingDate +
          '<div class="small text-muted">' +
          productNote +
          "</div></td>" +
          "<td>" +
          (customer ? customer.FirstName + " " + customer.LastName : "—") +
          "</td>" +
          "<td>" +
          (summary.SessionCount || w.NumberOfSessions) +
          "</td>" +
          "<td>" +
          formatZar(summary.Total) +
          "</td>" +
          "<td>" +
          depositNote +
          "</td>" +
          '<td><span class="' +
          statusClass(w.WeddingStatus) +
          '">' +
          w.WeddingStatus +
          "</span></td>" +
          "<td class=\"text-nowrap\">" +
          refundBtn +
          "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  async function refresh() {
    var packed = await Promise.all([
      RootzData.getWeddingBookings(),
      RootzData.getAppointments(),
      RootzData.getTransactions(),
      RootzData.getInventoryTransactions(),
    ]);
    cache.bookings = packed[0];
    cache.appointments = packed[1];
    cache.transactions = packed[2];
    cache.inventoryTransactions = packed[3];
    maps.appointments = {};
    cache.appointments.forEach(function (a) {
      maps.appointments[a.AppointmentID] = a;
    });
    maps.txns = {};
    cache.transactions.forEach(function (t) {
      maps.txns[t.TransactionID] = t;
    });
    renderCalendar();
    renderTable();
    if ($("modalWedding") && $("modalWedding").classList.contains("show")) {
      refreshAllSessionCalendars();
    }
  }

  async function openCreate() {
    setError("weddingError", "");
    $("formWedding").reset();
    $("wedSessions").value = "2";
    fillProducts();
    try {
      cache.appointments = await RootzData.getAppointments();
    } catch (err) {
      console.error("Could not refresh appointments for wedding dates", err);
    }
    renderSessionRows();
    updateEstimate();
    modalWedding.show();
  }

  function openRefund(id) {
    var booking = null;
    var i;
    for (i = 0; i < cache.bookings.length; i++) {
      if (String(cache.bookings[i].WeddingBookingID) === String(id)) {
        booking = cache.bookings[i];
        break;
      }
    }
    if (!booking) return;
    setError("refundError", "");
    var depositTxn = depositTxnForBooking(booking);
    if (!depositTxn) {
      showAlert("No deposit payment was found for this booking.", "danger");
      return;
    }
    if (refundTxnForBooking(booking)) {
      showAlert("This deposit has already been refunded.", "warning");
      return;
    }
    var original = depositTxn.PaymentMethod;
    $("refundBookingId").value = String(booking.WeddingBookingID);
    $("refundOriginalMethod").value = original;
    $("refundSummary").textContent =
      "Refund " +
      formatZar(booking.DepositAmount) +
      " to the original method stored on TRANSACTION: " +
      original +
      ".";
    var methods = ["Card", "EFT", "Cash"];
    if (original && methods.indexOf(original) === -1) methods.unshift(original);
    $("refundMethod").innerHTML = methods
      .map(function (method) {
        var sel = String(method).toLowerCase() === String(original).toLowerCase() ? " selected" : "";
        return '<option value="' + method + '"' + sel + ">" + method + "</option>";
      })
      .join("");
    modalRefund.show();
  }

  async function onCreate(event) {
    event.preventDefault();
    setError("weddingError", "");
    var sessions = collectSessions();
    if (!sessions.length) {
      setError("weddingError", "Add at least one session.");
      return;
    }
    var deposit = Number($("wedDeposit").value);
    if (!(deposit > 0)) {
      setError("weddingError", "Deposit amount must be greater than zero.");
      return;
    }
    var weddingDate = $("wedDate").value;
    var sessionRows = document.querySelectorAll("#wedSessionRows .wedding-session-row");
    var blocked = false;
    sessionRows.forEach(function (row) {
      var dateVal = row.querySelector(".wed-session-date").value;
      if (!dateVal) {
        blocked = "Choose an available date for every session.";
      } else if (isSessionDateBlocked(row, dateVal)) {
        blocked = "One or more session dates are in the past or fully booked for that stylist.";
      }
    });
    if (blocked) {
      setError("weddingError", blocked);
      return;
    }
    try {
      await RootzLayout.withBusy(RootzLayout.submitButton(event), async function () {
        var booking = await RootzData.createWeddingBooking({
          CustomerID: $("wedClient").value,
          WeddingDate: weddingDate,
          NumberOfSessions: sessions.length,
          DepositAmount: deposit,
          Sessions: sessions,
          ProductIDs: selectedProductIds(),
          PaymentMethod: $("wedPay").value,
          WeddingStatus: "Pending",
        });
        modalWedding.hide();
        var parts = weddingDate.split("-");
        cal.year = Number(parts[0]);
        cal.month = Number(parts[1]) - 1;
        await refresh();
        showAlert(
          "Wedding booking saved. " +
            sessions.length +
            " appointment(s) created. Deposit " +
            formatZar(booking.DepositAmount) +
            " recorded. Estimated total " +
            formatZar(booking.EstimatedTotal != null ? booking.EstimatedTotal : liveTotalForBooking(booking).Total) +
            ".",
          "success"
        );
      }, "Processing...");
    } catch (err) {
      setError("weddingError", err.message || String(err));
    }
  }

  async function onRefund(event) {
    event.preventDefault();
    setError("refundError", "");
    var original = $("refundOriginalMethod").value;
    var attempted = $("refundMethod").value;
    if (String(original).trim().toLowerCase() !== String(attempted).trim().toLowerCase()) {
      setError(
        "refundError",
        "Deposit refunds must go back to the original payment method (" +
          original +
          "). " +
          attempted +
          " is not allowed."
      );
      return;
    }
    try {
      await RootzLayout.withBusy(RootzLayout.submitButton(event), async function () {
        var result = await RootzData.refundWeddingDeposit($("refundBookingId").value, attempted);
        modalRefund.hide();
        await refresh();
        showAlert(
          "Refund of " +
            formatZar(result.Refund.Amount) +
            " processed via " +
            result.Refund.PaymentMethod +
            ".",
          "success"
        );
      }, "Processing...");
    } catch (err) {
      setError("refundError", err.message || String(err));
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    RootzLayout.init(["Owner"])
      .then(async function (user) {
        if (!user) return;

        modalWedding = new bootstrap.Modal($("modalWedding"));
        modalRefund = new bootstrap.Modal($("modalRefund"));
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

        cache.customers.forEach(function (c) {
          maps.customers[c.CustomerID] = c;
        });
        cache.staff.forEach(function (s) {
          maps.staff[s.StaffID] = s;
        });
        cache.services.forEach(function (s) {
          maps.services[s.ServiceID] = s;
        });
        cache.products.forEach(function (p) {
          maps.products[p.ProductID] = p;
        });

        $("wedClient").innerHTML = cache.customers
          .filter(function (c) {
            return c.IsActive !== false;
          })
          .map(function (c) {
            return (
              '<option value="' +
              c.CustomerID +
              '">' +
              c.FirstName +
              " " +
              c.LastName +
              "</option>"
            );
          })
          .join("");

        await refresh();
        RootzLayout.setPageLoading(false);

        $("calPrev").addEventListener("click", function () {
          cal.month -= 1;
          if (cal.month < 0) {
            cal.month = 11;
            cal.year -= 1;
          }
          renderCalendar();
        });
        $("calNext").addEventListener("click", function () {
          cal.month += 1;
          if (cal.month > 11) {
            cal.month = 0;
            cal.year += 1;
          }
          renderCalendar();
        });
        $("btnNewWedding").addEventListener("click", openCreate);
        $("formWedding").addEventListener("submit", onCreate);
        $("formWedding").addEventListener("input", updateEstimate);
        $("formWedding").addEventListener("change", updateEstimate);
        $("wedSessions").addEventListener("change", renderSessionRows);
        $("wedDate").addEventListener("change", renderSessionRows);
        $("wedSessionRows").addEventListener("click", function (event) {
          var row = event.target.closest(".wedding-session-row");
          if (!row) return;
          if (event.target.closest(".wed-cal-prev")) {
            event.preventDefault();
            shiftSessionCalendar(row, -1);
            return;
          }
          if (event.target.closest(".wed-cal-next")) {
            event.preventDefault();
            shiftSessionCalendar(row, 1);
            return;
          }
          var dayBtn = event.target.closest(".booking-cal-day");
          if (!dayBtn || dayBtn.disabled) return;
          event.preventDefault();
          var date = dayBtn.getAttribute("data-date");
          if (!date || isSessionDateBlocked(row, date)) return;
          row.querySelector(".wed-session-date").value = date;
          paintSessionCalendar(row);
        });
        $("wedSessionRows").addEventListener("change", function (event) {
          var row = event.target.closest(".wedding-session-row");
          if (!row) return;
          if (
            event.target.classList.contains("wed-session-staff") ||
            event.target.classList.contains("wed-session-service")
          ) {
            paintSessionCalendar(row);
          }
        });
        window.addEventListener("focus", async function () {
          if (!$("modalWedding") || !$("modalWedding").classList.contains("show")) return;
          try {
            cache.appointments = await RootzData.getAppointments();
            refreshAllSessionCalendars();
          } catch (err) {
            console.error("Could not refresh appointments for wedding dates", err);
          }
        });
        $("formRefund").addEventListener("submit", onRefund);
        $("weddingsBody").addEventListener("click", function (event) {
          var btn = event.target.closest("[data-action=refund]");
          if (!btn) return;
          openRefund(btn.getAttribute("data-id"));
        });
      })
      .catch(function (err) {
        RootzLayout.setPageLoading(false);
        console.error(err);
        showAlert(err.message || "Could not load wedding bookings.", "danger");
      });
  });
})();
