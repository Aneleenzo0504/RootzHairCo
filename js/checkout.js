(function () {
  "use strict";

  var mode = "appointment";
  var lastQuote = null;
  var cache = {
    appointments: [],
    customers: [],
    products: [],
    outstanding: [],
  };
  var saleLines = [];

  function $(id) {
    return document.getElementById(id);
  }

  function formatZar(amount) {
    return new Intl.NumberFormat("en-ZA", {
      style: "currency",
      currency: "ZAR",
      minimumFractionDigits: 2,
    }).format(Number(amount || 0));
  }

  function statusClass(status) {
    return "badge-status " + String(status || "").toLowerCase().replace(/\s+/g, "-");
  }

  function showAlert(message, kind) {
    if (window.RootzLayout && RootzLayout.toast) RootzLayout.toast(message, kind || "info");
  }

  function clearAlert() {
    var box = $("pageAlert");
    if (!box) return;
    box.className = "alert d-none no-print";
    box.textContent = "";
  }

  function queryParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function customerLabel(id) {
    var i;
    for (i = 0; i < cache.customers.length; i++) {
      if (String(cache.customers[i].CustomerID) === String(id)) {
        return cache.customers[i].FirstName + " " + cache.customers[i].LastName;
      }
    }
    return id || "";
  }

  function fillSelect(el, options, selected) {
    if (!el) return;
    el.innerHTML = options
      .map(function (opt) {
        return (
          '<option value="' +
          opt.value +
          '"' +
          (String(opt.value) === String(selected) ? " selected" : "") +
          ">" +
          opt.label +
          "</option>"
        );
      })
      .join("");
  }

  function setMode(next) {
    mode = next;
    $("appointmentFields").classList.toggle("d-none", mode !== "appointment");
    $("saleFields").classList.toggle("d-none", mode !== "sale");
    $("checkoutFormTitle").textContent =
      mode === "sale" ? "New sale" : "Appointment checkout";
    $("btnModeAppointment").classList.toggle("is-active", mode === "appointment");
    $("btnModeSale").classList.toggle("is-active", mode === "sale");
    if (window.RootzLayout && RootzLayout.refreshSegments) RootzLayout.refreshSegments();
    refreshQuote();
  }

  function completedAppointments() {
    return cache.appointments.filter(function (a) {
      return a.Status === "Completed";
    });
  }

  function renderAppointmentOptions(selected) {
    var rows = completedAppointments().slice().sort(function (a, b) {
      return String(b.AppointmentDate).localeCompare(String(a.AppointmentDate));
    });
    fillSelect(
      $("checkoutAppointment"),
      [{ value: "", label: "Select an appointment" }].concat(
        rows.map(function (a) {
          return {
            value: String(a.AppointmentID),
            label:
              a.AppointmentDate +
              " · " +
              customerLabel(a.CustomerID) +
              (a.IsWedding ? " · Wedding" : ""),
          };
        })
      ),
      selected || ""
    );
  }

  function renderCustomerOptions(selected) {
    fillSelect(
      $("checkoutCustomer"),
      [{ value: "", label: "Select a client" }].concat(
        cache.customers
          .filter(function (c) {
            return c.IsActive !== false;
          })
          .map(function (c) {
            return {
              value: String(c.CustomerID),
              label: c.FirstName + " " + c.LastName,
            };
          })
      ),
      selected || ""
    );
  }

  function renderSaleLines() {
    var host = $("saleLines");
    if (!host) return;
    if (!saleLines.length) {
      host.innerHTML = '<p class="empty-note">Add at least one product.</p>';
      return;
    }
    var productOpts = cache.products
      .filter(function (p) {
        return p.IsActive !== false;
      })
      .map(function (p) {
        return (
          '<option value="' +
          p.ProductID +
          '">' +
          p.ProductName +
          " · " +
          formatZar(p.UnitPrice) +
          "</option>"
        );
      })
      .join("");
    host.innerHTML = saleLines
      .map(function (line, index) {
        return (
          '<div class="row g-2 mb-2 align-items-end" data-line="' +
          index +
          '">' +
          '<div class="col-7"><select class="form-select" data-field="product">' +
          productOpts.replace(
            'value="' + line.ProductID + '"',
            'value="' + line.ProductID + '" selected'
          ) +
          "</select></div>" +
          '<div class="col-3"><input type="number" min="1" step="1" class="form-control" data-field="qty" value="' +
          line.Quantity +
          '" /></div>' +
          '<div class="col-2"><button type="button" class="btn btn-outline-danger w-100" data-remove="' +
          index +
          '">&times;</button></div>' +
          "</div>"
        );
      })
      .join("");
  }

  function currentLineItems() {
    return saleLines
      .filter(function (line) {
        return line.ProductID && Number(line.Quantity) > 0;
      })
      .map(function (line) {
        return { ProductID: line.ProductID, Quantity: Number(line.Quantity) };
      });
  }

  function quoteInput() {
    var input = {};
    if ($("checkoutDiscount").dataset.touched === "1") {
      input.DiscountAmount = Number($("checkoutDiscount").value || 0);
    }
    if ($("checkoutLoyalty").dataset.touched === "1") {
      input.LoyaltyPoints = Number($("checkoutLoyalty").value || 0);
    }
    var txnId = queryParam("transactionId");
    if (mode === "appointment") {
      input.AppointmentID = $("checkoutAppointment").value || queryParam("appointmentId");
    } else {
      input.CustomerID = $("checkoutCustomer").value;
      input.LineItems = currentLineItems();
      if (txnId) input.TransactionID = txnId;
    }
    if (mode === "appointment" && txnId && !input.AppointmentID) {
      input.TransactionID = txnId;
    }
    return input;
  }

  function renderReceipt(quote, result) {
    var host = $("receiptHost");
    if (!host) return;
    if (!quote) {
      host.innerHTML = '<p class="empty-note mb-0">Select an appointment or start a new sale.</p>';
      return;
    }
    var paid = result && result.Transaction ? Number(result.Transaction.AmountPaid) : quote.AmountPaid;
    var status = result && result.Transaction ? result.Transaction.PaymentStatus : quote.PaymentStatus;
    var title = "Quote";
    if (result && result.Receipt) title = "Receipt";
    else if (result && result.Partial) title = "Partial payment";
    else if (status === "Paid") title = "Receipt";
    else if (status === "Partial") title = "Balance outstanding";

    var serviceRows = (quote.Services || [])
      .map(function (s) {
        return "<tr><td>" + s.ServiceName + "</td><td class=\"text-end\">" + formatZar(s.Price) + "</td></tr>";
      })
      .join("");
    var productRows = (quote.Products || [])
      .map(function (p) {
        return (
          "<tr><td>" +
          p.ProductName +
          " × " +
          p.Quantity +
          "</td><td class=\"text-end\">" +
          formatZar(p.LineTotal) +
          "</td></tr>"
        );
      })
      .join("");

    host.innerHTML =
      '<div class="checkout-receipt" id="printableReceipt">' +
      "<h2 class=\"mb-1\">" +
      title +
      "</h2>" +
      '<p class="small text-muted mb-3">' +
      (quote.CustomerName || "Client") +
      (quote.IsWedding ? " · Wedding booking" : "") +
      (quote.TransactionID ? " · #" + quote.TransactionID : "") +
      "</p>" +
      '<table class="table table-sm mb-3"><tbody>' +
      (serviceRows || "") +
      (productRows || "") +
      "</tbody></table>" +
      '<div class="checkout-totals">' +
      '<div class="d-flex justify-content-between"><span>Subtotal</span><strong>' +
      formatZar(quote.Subtotal) +
      "</strong></div>" +
      '<div class="d-flex justify-content-between"><span>Discount</span><span>' +
      formatZar(quote.DiscountAmount) +
      "</span></div>" +
      '<div class="d-flex justify-content-between"><span>VAT (15%)</span><span>' +
      formatZar(quote.Tax) +
      "</span></div>" +
      '<div class="d-flex justify-content-between mt-2"><span>Total due</span><strong>' +
      formatZar(quote.Total) +
      "</strong></div>" +
      '<div class="d-flex justify-content-between"><span>Already paid</span><span>' +
      formatZar(paid) +
      "</span></div>" +
      '<div class="d-flex justify-content-between"><span>Outstanding</span><strong>' +
      formatZar(quote.AmountDue) +
      "</strong></div>" +
      '<div class="mt-2"><span class="' +
      statusClass(status) +
      '">' +
      (status || "Unpaid") +
      "</span></div>" +
      "</div></div>";

    $("refundTransactionId").value = quote.TransactionID || "";
    $("refundAmount").value = paid > 0 ? paid.toFixed(2) : "";
    if (quote.PaymentMethod) $("refundMethod").value = quote.PaymentMethod;
    $("btnRefund").disabled = !quote.TransactionID || !(paid > 0);
  }

  async function refreshQuote() {
    try {
      var input = quoteInput();
      if (mode === "appointment" && !input.AppointmentID && !input.TransactionID) {
        lastQuote = null;
        renderReceipt(null);
        return;
      }
      if (mode === "sale" && (!input.CustomerID || !input.LineItems.length) && !input.TransactionID) {
        lastQuote = null;
        renderReceipt(null);
        return;
      }
      lastQuote = await RootzData.quoteCheckout(input);
      if ($("checkoutDiscount").dataset.touched !== "1") {
        $("checkoutDiscount").value = Number(lastQuote.DiscountAmount || 0);
      }
      if (lastQuote.CustomerID && $("checkoutCustomer")) {
        $("checkoutCustomer").value = lastQuote.CustomerID;
      }
      renderReceipt(lastQuote);
      if (lastQuote.AmountDue > 0 && (!$("checkoutPaid").value || $("checkoutPaid").dataset.autofill !== "off")) {
        $("checkoutPaid").value = lastQuote.AmountDue.toFixed(2);
      }
      $("loyaltyHint").textContent =
        "1 point = R1 · available " + (lastQuote.LoyaltyBalance || 0);
      if (lastQuote.PaymentMethod) $("checkoutMethod").value = lastQuote.PaymentMethod;
    } catch (err) {
      lastQuote = null;
      renderReceipt(null);
      showAlert(err.message || "Could not calculate the total.", "danger");
    }
  }

  function renderFollowUp(rows) {
    var tbody = $("followUpBody");
    if (!tbody) return;
    if (!rows.length) {
      tbody.innerHTML =
        RootzLayout.emptyRow(5, {
          icon: "circle-check",
          title: "Nothing outstanding",
          message: "Paid-up clients will leave this list empty — that’s a good day.",
        });
      return;
    }
    tbody.innerHTML = rows
      .map(function (row) {
        var href = row.AppointmentID
          ? "checkout.html?appointmentId=" + encodeURIComponent(row.AppointmentID)
          : "checkout.html?transactionId=" + encodeURIComponent(row.TransactionID);
        return (
          "<tr><td>" +
          (row.CustomerName || row.CustomerID || "") +
          "</td><td>" +
          (row.TransactionDate || "") +
          '</td><td><span class="' +
          statusClass(row.PaymentStatus) +
          '">' +
          row.PaymentStatus +
          "</span></td><td>" +
          formatZar(row.AmountDue) +
          '</td><td><a class="btn btn-sm btn-rootz" href="' +
          href +
          '">Collect</a></td></tr>'
        );
      })
      .join("");
  }

  async function onCheckout(event) {
    event.preventDefault();
    clearAlert();
    try {
      await RootzLayout.withBusy($("btnTakePayment"), async function () {
        var input = quoteInput();
        input.PaymentMethod = $("checkoutMethod").value;
        input.AmountPaid = Number($("checkoutPaid").value);
        if (lastQuote && input.AmountPaid > lastQuote.AmountDue + 0.001) {
          throw new Error("Amount paid cannot be more than the amount due. Please correct it.");
        }
        var result = await RootzData.processCheckout(input);
        lastQuote = result.Quote;
        renderReceipt(result.Quote, result);
        cache.outstanding = await RootzData.getOutstandingBalances();
        renderFollowUp(cache.outstanding);
        if (result.Receipt) {
          showAlert("Payment recorded. Receipt is ready to print.", "success");
        } else {
          showAlert(
            "Partial payment recorded. Outstanding " + formatZar(result.Quote.AmountDue) + ".",
            "warning"
          );
        }
      }, "Processing...");
    } catch (err) {
      showAlert(err.message || "Payment could not be processed.", "danger");
    }
  }

  async function onRefund(event) {
    event.preventDefault();
    clearAlert();
    try {
      await RootzLayout.withBusy($("btnRefund"), async function () {
        var id = $("refundTransactionId").value;
        if (!id) throw new Error("Take or open a payment first.");
        var result = await RootzData.refundTransaction(
          id,
          $("refundMethod").value,
          $("refundAmount").value
        );
        showAlert(
          "Refund of " + formatZar(result.Refund.Amount) + " recorded to " + result.Refund.PaymentMethod + ".",
          "success"
        );
        cache.outstanding = await RootzData.getOutstandingBalances();
        renderFollowUp(cache.outstanding);
        await refreshQuote();
      }, "Processing...");
    } catch (err) {
      showAlert(err.message || "Refund could not be processed.", "danger");
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    RootzLayout.init(["Owner", "Assistant"])
      .then(function (user) {
        if (!user) return null;
        return Promise.all([
          RootzData.getAppointments(),
          RootzData.getCustomers(),
          RootzData.getInventory(),
          RootzData.getOutstandingBalances(),
        ]);
      })
      .then(function (parts) {
        if (!parts) return;
        cache.appointments = parts[0] || [];
        cache.customers = parts[1] || [];
        cache.products = parts[2] || [];
        cache.outstanding = parts[3] || [];

        renderAppointmentOptions(queryParam("appointmentId"));
        renderCustomerOptions();
        renderFollowUp(cache.outstanding);

        var startAppt = queryParam("appointmentId");
        var startTxn = queryParam("transactionId");
        if (startTxn && !startAppt) setMode("sale");
        else setMode("appointment");
        if (startAppt) $("checkoutAppointment").value = startAppt;

        $("btnModeAppointment").addEventListener("click", function () {
          setMode("appointment");
        });
        $("btnModeSale").addEventListener("click", function () {
          setMode("sale");
        });
        $("checkoutAppointment").addEventListener("change", refreshQuote);
        $("checkoutCustomer").addEventListener("change", refreshQuote);
        $("checkoutDiscount").addEventListener("input", function () {
          $("checkoutDiscount").dataset.touched = "1";
          refreshQuote();
        });
        $("checkoutLoyalty").addEventListener("input", function () {
          $("checkoutLoyalty").dataset.touched = "1";
          refreshQuote();
        });
        $("checkoutPaid").addEventListener("input", function () {
          $("checkoutPaid").dataset.autofill = "off";
        });
        $("btnAddLine").addEventListener("click", function () {
          var first = cache.products.filter(function (p) {
            return p.IsActive !== false;
          })[0];
          if (!first) {
            showAlert("No products are available to sell.", "warning");
            return;
          }
          saleLines.push({ ProductID: first.ProductID, Quantity: 1 });
          renderSaleLines();
          refreshQuote();
        });
        $("saleLines").addEventListener("change", function (event) {
          var row = event.target.closest("[data-line]");
          if (!row) return;
          var index = Number(row.getAttribute("data-line"));
          if (event.target.getAttribute("data-field") === "product") {
            saleLines[index].ProductID = event.target.value;
          }
          if (event.target.getAttribute("data-field") === "qty") {
            saleLines[index].Quantity = Number(event.target.value);
          }
          refreshQuote();
        });
        $("saleLines").addEventListener("click", function (event) {
          var btn = event.target.closest("[data-remove]");
          if (!btn) return;
          saleLines.splice(Number(btn.getAttribute("data-remove")), 1);
          renderSaleLines();
          refreshQuote();
        });
        $("formCheckout").addEventListener("submit", onCheckout);
        $("formRefund").addEventListener("submit", onRefund);
        $("btnPrintReceipt").addEventListener("click", function () {
          window.print();
        });

        refreshQuote();
        RootzLayout.setPageLoading(false);
      })
      .catch(function (err) {
        RootzLayout.setPageLoading(false);
        showAlert(err.message || "Could not load payments.", "danger");
      });
  });
})();
