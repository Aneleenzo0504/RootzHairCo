(function () {
  "use strict";

  var cache = {
    user: null,
    customers: [],
    appointments: [],
    staff: [],
    services: [],
    selectedId: null,
    loyalty: null,
  };
  var maps = { staff: {}, services: {} };
  var modalClient;
  var modalRedeem;

  function $(id) {
    return document.getElementById(id);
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

  function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function normalizePhone(phone) {
    return String(phone || "").replace(/\s+/g, "");
  }

  function findDuplicate(email, phone, excludeId) {
    var em = normalizeEmail(email);
    var ph = normalizePhone(phone);
    for (var i = 0; i < cache.customers.length; i++) {
      var c = cache.customers[i];
      if (c.CustomerID === excludeId) continue;
      if (normalizeEmail(c.Email) === em) {
        return "A client with this email already exists (" + c.FirstName + " " + c.LastName + ").";
      }
      if (normalizePhone(c.Phone) === ph) {
        return "A client with this phone number already exists (" + c.FirstName + " " + c.LastName + ").";
      }
    }
    return "";
  }

  function showArchived() {
    return !!( $("showArchivedClients") && $("showArchivedClients").checked );
  }

  function visibleCustomers() {
    var q = String(($("clientSearch") && $("clientSearch").value) || "")
      .trim()
      .toLowerCase();
    var list = cache.customers;
    if (cache.user && cache.user.Role === "Client") {
      list = list.filter(function (c) {
        return c.CustomerID === cache.user.CustomerID;
      });
    } else if (!showArchived()) {
      list = list.filter(function (c) {
        return c.IsActive !== false;
      });
    }
    if (!q) return list.slice();
    return list.filter(function (c) {
      var blob = (
        c.FirstName +
        " " +
        c.LastName +
        " " +
        c.Email +
        " " +
        c.Phone
      ).toLowerCase();
      return blob.indexOf(q) !== -1;
    });
  }

  function formatWhen(date, time) {
    var stamp = String(time || "00:00");
    if (stamp.length === 5) stamp += ":00";
    var d = new Date(date + "T" + stamp);
    if (isNaN(d.getTime())) return date + " " + time;
    return d.toLocaleString("en-ZA", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function renderList() {
    var host = $("clientList");
    var rows = visibleCustomers().sort(function (a, b) {
      return (a.LastName + a.FirstName).localeCompare(b.LastName + b.FirstName);
    });
    if (!rows.length) {
      host.innerHTML = RootzLayout.emptyState({
        icon: "users",
        title: "No matching clients",
        message: "Try another search, or add a new client profile.",
        action: "add-client",
        actionLabel: "Add Client",
      });
      return;
    }
    host.innerHTML = rows
      .map(function (c) {
        var active = String(c.CustomerID) === String(cache.selectedId) ? " active" : "";
        return (
          '<button type="button" class="client-row' +
          active +
          '" data-id="' +
          c.CustomerID +
          '">' +
          '<span class="client-row-name">' +
          c.FirstName +
          " " +
          c.LastName +
          (c.IsActive === false ? ' <span class="badge-status cancelled">Archived</span>' : "") +
          "</span>" +
          '<span class="client-row-sub">' +
          c.Phone +
          " · " +
          c.Email +
          "</span>" +
          "</button>"
        );
      })
      .join("");

    host.querySelectorAll(".client-row").forEach(function (card) {
      card.addEventListener("click", onClientCardClick);
    });
  }

  async function onClientCardClick(event) {
    console.log("client card click fired", event.currentTarget.getAttribute("data-id"));
    try {
      await showDetail(event.currentTarget.getAttribute("data-id"));
    } catch (err) {
      console.error("client card click failed", err);
      showAlert(err.message || "Could not load this client.", "danger");
    }
  }

  function historyFor(customerId) {
    var source = cache.detailAppointments || cache.appointments;
    return source
      .filter(function (a) {
        return String(a.CustomerID) === String(customerId);
      })
      .sort(function (a, b) {
        return (b.AppointmentDate + " " + b.AppointmentTime).localeCompare(
          a.AppointmentDate + " " + a.AppointmentTime
        );
      });
  }

  function renderHistory(customerId) {
    var rows = historyFor(customerId);
    var tbody = $("historyBody");
    if (!rows.length) {
      tbody.innerHTML = RootzLayout.emptyRow(4, {
        icon: "scissors",
        title: "No visits yet",
        message: "Their appointment history will appear here after the first booking.",
      });
      return;
    }
    tbody.innerHTML = rows
      .map(function (a) {
        var service = maps.services[a.ServiceID];
        var staff = maps.staff[a.StaffID];
        return (
          "<tr>" +
          "<td>" +
          formatWhen(a.AppointmentDate, a.AppointmentTime) +
          "</td>" +
          "<td>" +
          (service ? service.ServiceName : a.ServiceID) +
          "</td>" +
          "<td>" +
          (staff ? staff.FirstName + " " + staff.LastName : a.StaffID) +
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

  async function showDetail(id) {
    cache.selectedId = id;
    var details;
    try {
      details = await RootzData.getClientDetails(id);
    } catch (err) {
      console.error("getClientDetails failed", err);
      throw err;
    }

    var customer = details.customer;
    if (!customer) {
      throw new Error("No customer record returned for " + id);
    }
    cache.loyalty = details.loyalty || { Balance: 0, Earned: 0, Redeemed: 0 };
    cache.detailAppointments = details.appointments || [];

    $("clientDetailEmpty").classList.add("d-none");
    $("clientDetail").classList.remove("d-none");
    $("detailName").textContent = customer.FirstName + " " + customer.LastName;
    if ($("detailEmail")) $("detailEmail").textContent = customer.Email;
    if ($("detailPhone")) $("detailPhone").textContent = customer.Phone;
    if ($("detailRegistered")) $("detailRegistered").textContent = customer.DateRegistered || "—";
    if ($("detailNotes")) $("detailNotes").textContent = customer.Notes || "—";
    if ($("selfFirst")) $("selfFirst").value = customer.FirstName || "";
    if ($("selfLast")) $("selfLast").value = customer.LastName || "";
    if ($("selfEmail")) $("selfEmail").value = customer.Email || "";
    if ($("selfPhone")) $("selfPhone").value = customer.Phone || "";
    if ($("selfRegistered")) $("selfRegistered").textContent = customer.DateRegistered || "—";

    var archived = customer.IsActive === false;
    var badge = $("detailArchiveBadge");
    badge.textContent = archived ? "Archived" : "Active";
    badge.className = "badge-status " + (archived ? "cancelled" : "confirmed");

    var archiveBtn = $("btnArchiveClient");
    var restoreBtn = $("btnRestoreClient");
    if (archiveBtn) {
      archiveBtn.classList.toggle("d-none", archived);
      archiveBtn.disabled = archived;
    }
    if (restoreBtn) {
      restoreBtn.classList.toggle("d-none", !archived);
    }

    $("detailPoints").textContent = String(cache.loyalty.Balance);
    $("detailPointsMeta").textContent =
      cache.loyalty.Earned +
      " earned · " +
      cache.loyalty.Redeemed +
      " redeemed · 1 pt = R1";

    $("btnRedeem").disabled = archived || cache.loyalty.Balance <= 0;
    renderHistory(id);
    if (!cache.user || cache.user.Role !== "Client") {
      renderList();
    }
  }

  function openAdd() {
    setError("clientError", "");
    $("formClient").reset();
    modalClient.show();
  }

  function openRedeem() {
    if (!cache.selectedId || !cache.loyalty) return;
    setError("redeemError", "");
    $("redeemSummary").textContent =
      "Current balance: " + cache.loyalty.Balance + " points.";
    $("redeemPoints").value = "";
    $("redeemPoints").max = String(cache.loyalty.Balance);
    modalRedeem.show();
  }

  async function onAdd(event) {
    event.preventDefault();
    setError("clientError", "");
    var data = {
      FirstName: $("clientFirst").value.trim(),
      LastName: $("clientLast").value.trim(),
      Email: $("clientEmail").value.trim(),
      Phone: normalizePhone($("clientPhone").value),
      Notes: $("clientNotes").value.trim(),
    };

    var dup = findDuplicate(data.Email, data.Phone, null);
    if (dup) {
      setError("clientError", dup);
      return;
    }

    try {
      await RootzLayout.withBusy(RootzLayout.submitButton(event), async function () {
        var created = await RootzData.createCustomer(data);
        cache.customers = await RootzData.getCustomers();
        modalClient.hide();
        showAlert(created.FirstName + " " + created.LastName + " was added.", "success");
        await showDetail(created.CustomerID);
      }, "Processing...");
    } catch (err) {
      setError("clientError", err.message || String(err));
    }
  }

  async function onArchive() {
    if (!cache.selectedId) return;
    try {
      await RootzData.archiveProfile(cache.selectedId);
      cache.customers = await RootzData.getCustomers();
      showAlert("Client archived. History and loyalty points were kept.", "success");
      if (showArchived()) await showDetail(cache.selectedId);
      else {
        cache.selectedId = null;
        $("clientDetail").classList.add("d-none");
        $("clientDetailEmpty").classList.remove("d-none");
        renderList();
      }
    } catch (err) {
      showAlert(err.message || String(err), "danger");
    }
  }

  async function onRestore() {
    if (!cache.selectedId) return;
    try {
      await RootzData.reactivateAccount("Customer", cache.selectedId);
      cache.customers = await RootzData.getCustomers();
      showAlert("Client restored.", "success");
      await showDetail(cache.selectedId);
    } catch (err) {
      showAlert(err.message || String(err), "danger");
    }
  }

  async function onRedeem(event) {
    event.preventDefault();
    setError("redeemError", "");
    var points = Number($("redeemPoints").value);
    var balance = cache.loyalty ? cache.loyalty.Balance : 0;

    if (!points || points <= 0) {
      setError("redeemError", "Enter a number of points greater than zero.");
      return;
    }
    if (points > balance) {
      setError(
        "redeemError",
        "Cannot redeem " + points + " points. Balance is only " + balance + "."
      );
      return;
    }

    try {
      await RootzLayout.withBusy(RootzLayout.submitButton(event), async function () {
        var result = await RootzData.redeemLoyaltyPoints(cache.selectedId, points);
        cache.customers = await RootzData.getCustomers();
        modalRedeem.hide();
        showAlert(
          "Redeemed " +
            result.PointsRedeemed +
            " points (R" +
            result.DiscountAmount +
            " off). New balance: " +
            result.Balance +
            ".",
          "success"
        );
        await showDetail(cache.selectedId);
      }, "Processing...");
    } catch (err) {
      setError("redeemError", err.message || String(err));
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    RootzLayout.init(["Owner", "Assistant", "Client"])
      .then(async function (layoutUser) {
        if (!layoutUser) return;
        cache.user = layoutUser;
        var isClient = cache.user.Role === "Client";

        var refs = await Promise.all([RootzData.getStaff(), RootzData.getServices()]);
        cache.staff = refs[0];
        cache.services = refs[1];
        cache.staff.forEach(function (s) {
          maps.staff[s.StaffID] = s;
        });
        cache.services.forEach(function (s) {
          maps.services[s.ServiceID] = s;
        });

        if (isClient) {
          if (!cache.user.CustomerID) {
            throw new Error("Your account is not linked to a customer profile.");
          }
          await showDetail(cache.user.CustomerID);
          RootzLayout.setPageLoading(false);
          if ($("formSelfProfile")) {
            $("formSelfProfile").addEventListener("submit", async function (event) {
              event.preventDefault();
              try {
                await RootzLayout.withBusy($("selfProfileBtn"), async function () {
                  var result = await RootzAuth.saveOwnContactDetails({
                    FirstName: $("selfFirst").value.trim(),
                    LastName: $("selfLast").value.trim(),
                    Email: $("selfEmail").value.trim(),
                    Phone: $("selfPhone").value.trim(),
                  });
                  cache.user = RootzAuth.getCurrentUser();
                  if (result.EmailWarning) showAlert(result.EmailWarning, "warning");
                  else showAlert("Your details were saved.", "success");
                  await showDetail(cache.user.CustomerID);
                }, "Processing...");
              } catch (err) {
                showAlert(err.message || "Could not save your details.", "danger");
              }
            });
          }
          return;
        }

        modalClient = new bootstrap.Modal($("modalClient"));
        modalRedeem = new bootstrap.Modal($("modalRedeem"));

        var lists = await Promise.all([RootzData.getCustomers(), RootzData.getAppointments()]);
        cache.customers = lists[0];
        cache.appointments = lists[1];
        renderList();
        RootzLayout.setPageLoading(false);

        $("clientSearch").addEventListener("input", renderList);
        if ($("showArchivedClients")) {
          $("showArchivedClients").addEventListener("change", function () {
            cache.selectedId = null;
            $("clientDetail").classList.add("d-none");
            $("clientDetailEmpty").classList.remove("d-none");
            renderList();
          });
        }
        $("btnAddClient").addEventListener("click", openAdd);
        $("btnRedeem").addEventListener("click", openRedeem);
        if ($("btnArchiveClient")) $("btnArchiveClient").addEventListener("click", onArchive);
        if ($("btnRestoreClient")) $("btnRestoreClient").addEventListener("click", onRestore);
        $("formClient").addEventListener("submit", onAdd);
        $("formRedeem").addEventListener("submit", onRedeem);
      })
      .catch(function (err) {
        RootzLayout.setPageLoading(false);
        console.error(err);
        showAlert(err.message || "Could not load clients.", "danger");
      });
  });
})();
