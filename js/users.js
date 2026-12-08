(function () {
  "use strict";

  function $(id) {
    return document.getElementById(id);
  }

  function showAlert(message, kind) {
    if (window.RootzLayout && RootzLayout.toast) RootzLayout.toast(message, kind || "info");
  }

  function statusBadge(active) {
    return active !== false
      ? '<span class="badge-status paid">Active</span>'
      : '<span class="badge-status unpaid">Deactivated</span>';
  }

  var staffCache = [];
  var clientCache = [];

  function hasLogin(s) {
    return s && s.AuthUserID != null && String(s.AuthUserID).trim() !== "";
  }

  function findStaff(id) {
    var i;
    for (i = 0; i < staffCache.length; i++) {
      if (String(staffCache[i].StaffID) === String(id)) return staffCache[i];
    }
    return null;
  }

  function findClient(id) {
    var i;
    for (i = 0; i < clientCache.length; i++) {
      if (String(clientCache[i].CustomerID) === String(id)) return clientCache[i];
    }
    return null;
  }

  function loginBadge(row) {
    return hasLogin(row)
      ? '<span class="badge-status paid">Linked</span>'
      : '<span class="badge-status unpaid">No login</span>';
  }

  function renderStaff(rows, current) {
    staffCache = rows || [];
    var tbody = $("staffBody");
    if (!staffCache.length) {
      tbody.innerHTML = RootzLayout.emptyRow(5, {
        icon: "user-shield",
        title: "No staff accounts",
        message: "Add an assistant to give them a salon login.",
      });
      return;
    }
    tbody.innerHTML = staffCache
      .map(function (s) {
        var roleSelect =
          s.IsActive === false
            ? s.Role
            : '<select class="form-select form-select-sm" data-role="' +
              s.StaffID +
              '"><option value="Assistant"' +
              (s.Role === "Assistant" ? " selected" : "") +
              '>Assistant</option><option value="Owner"' +
              (s.Role === "Owner" ? " selected" : "") +
              ">Owner</option></select>";
        var actions = "";
        if (!hasLogin(s)) {
          actions +=
            '<button type="button" class="btn btn-sm btn-rootz me-1" data-setup-login="' +
            s.StaffID +
            '">Set Up Login</button>';
        }
        actions +=
          '<button type="button" class="btn btn-sm btn-outline-rootz me-1" data-edit-staff="' +
          s.StaffID +
          '">Edit</button>';
        if (s.IsActive === false) {
          actions +=
            '<button type="button" class="btn btn-sm btn-rootz me-1" data-reactivate-staff="' +
            s.StaffID +
            '">Reactivate</button>';
        } else if (!(current && String(current.StaffID) === String(s.StaffID))) {
          actions +=
            '<button type="button" class="btn btn-sm btn-outline-danger" data-deactivate-staff="' +
            s.StaffID +
            '">Deactivate</button>';
        }
        return (
          "<tr><td>" +
          s.FirstName +
          " " +
          s.LastName +
          "</td><td>" +
          (s.Email || "") +
          "</td><td>" +
          roleSelect +
          "</td><td>" +
          statusBadge(s.IsActive) +
          '</td><td class="text-nowrap">' +
          actions +
          "</td></tr>"
        );
      })
      .join("");
  }

  function customerFullName(c) {
    return String((c && c.FirstName) || "").trim() + " " + String((c && c.LastName) || "").trim();
  }

  function logClientLoginCompare(rows, bookedCustomerIds) {
    var wanted = {
      "Enzo Kuhle": null,
      "Sipho Mbule": null,
      "Roxanne Ferreira": null,
    };
    (rows || []).forEach(function (c) {
      var name = customerFullName(c);
      if (Object.prototype.hasOwnProperty.call(wanted, name)) wanted[name] = c;
    });
    var fields = {};
    Object.keys(wanted).forEach(function (name) {
      var row = wanted[name];
      if (!row) return;
      Object.keys(row).forEach(function (key) {
        fields[key] = true;
      });
    });
    var comparison = {};
    Object.keys(wanted).forEach(function (name) {
      var row = wanted[name];
      var dump = { _found: !!row };
      if (row) {
        Object.keys(fields).forEach(function (key) {
          dump[key] = row[key];
        });
        dump._hasLogin = hasLogin(row);
        dump._isActive = row.IsActive !== false;
        dump._inBookedMap = !!bookedCustomerIds[String(row.CustomerID)];
        dump._oldShowSetupLogin = !hasLogin(row) && !!bookedCustomerIds[String(row.CustomerID)];
        dump._newShowSetupLogin = !hasLogin(row) && row.IsActive !== false;
      }
      comparison[name] = dump;
    });
    console.log("[User Accounts] CUSTOMER compare (Enzo / Sipho Mbule vs Roxanne)", comparison);
    console.table(
      Object.keys(comparison).map(function (name) {
        var row = comparison[name];
        return {
          name: name,
          found: row._found,
          CustomerID: row.CustomerID,
          Email: row.Email,
          Phone: row.Phone,
          AuthUserID: row.AuthUserID,
          IsActive: row.IsActive,
          _hasLogin: row._hasLogin,
          _inBookedMap: row._inBookedMap,
          _oldShowSetupLogin: row._oldShowSetupLogin,
          _newShowSetupLogin: row._newShowSetupLogin,
        };
      })
    );
  }

  function renderClients(rows, bookedCustomerIds) {
    clientCache = rows || [];
    bookedCustomerIds = bookedCustomerIds || {};
    logClientLoginCompare(clientCache, bookedCustomerIds);
    var tbody = $("clientBody");
    if (!clientCache.length) {
      tbody.innerHTML = RootzLayout.emptyRow(6, {
        icon: "users",
        title: "No client logins yet",
        message: "Client accounts appear here after their first booking or registration.",
      });
      return;
    }
    tbody.innerHTML = clientCache
      .map(function (c) {
        var actions = "";
        if (c.IsActive === false) {
          actions +=
            '<button type="button" class="btn btn-sm btn-rootz me-1" data-reactivate-client="' +
            c.CustomerID +
            '">Reactivate</button>';
        } else if (!hasLogin(c)) {
          actions +=
            '<button type="button" class="btn btn-sm btn-rootz me-1" data-setup-client="' +
            c.CustomerID +
            '">Set Up Login</button>';
        } else {
          actions +=
            '<button type="button" class="btn btn-sm btn-outline-danger" data-deactivate-client="' +
            c.CustomerID +
            '">Deactivate</button>';
        }
        return (
          "<tr><td>" +
          c.FirstName +
          " " +
          c.LastName +
          "</td><td>" +
          (c.Email || "") +
          "</td><td>" +
          (c.Phone || "") +
          "</td><td>" +
          loginBadge(c) +
          "</td><td>" +
          statusBadge(c.IsActive) +
          '</td><td class="text-nowrap">' +
          actions +
          "</td></tr>"
        );
      })
      .join("");
  }

  async function refresh(current) {
    var packed = await Promise.all([
      RootzData.getStaff(),
      RootzData.getCustomers(),
      RootzData.getAppointments(),
    ]);
    var staff = packed[0];
    var clients = packed[1];
    var appointments = packed[2];
    var booked = {};
    var i;
    for (i = 0; i < (appointments || []).length; i++) {
      booked[String(appointments[i].CustomerID)] = true;
    }
    renderStaff(staff, current);
    renderClients(clients, booked);
  }

  document.addEventListener("DOMContentLoaded", function () {
    RootzLayout.init(["Owner"])
      .then(async function (user) {
        if (!user) return;
        $("userPassword").value = RootzAuth.generateTempPassword();
        await refresh(user);
        RootzLayout.setPageLoading(false);

        function clearAddUserErrors() {
          $("addUserError").classList.add("d-none");
          ["userFirst", "userLast", "userEmail", "userPhone", "userPassword"].forEach(function (id) {
            var input = $(id);
            var box = $(id + "Error");
            if (input) input.classList.remove("is-invalid");
            if (box) {
              box.textContent = "";
              box.classList.add("d-none");
            }
          });
        }

        function applyAddUserErrors(errors) {
          var map = {
            FirstName: "userFirst",
            LastName: "userLast",
            Email: "userEmail",
            Phone: "userPhone",
            Password: "userPassword",
          };
          Object.keys(map).forEach(function (key) {
            var id = map[key];
            var input = $(id);
            var box = $(id + "Error");
            var message = errors && errors[key];
            if (input) input.classList.toggle("is-invalid", !!message);
            if (box) {
              box.textContent = message || "";
              box.classList.toggle("d-none", !message);
            }
          });
        }

        $("formAddUser").addEventListener("submit", async function (event) {
          event.preventDefault();
          clearAddUserErrors();
          var payload = {
            Kind: "Staff",
            Role: "Assistant",
            FirstName: $("userFirst").value.trim(),
            LastName: $("userLast").value.trim(),
            Email: $("userEmail").value.trim(),
            Phone: $("userPhone").value.trim(),
            Password: $("userPassword").value,
          };
          var check = RootzAuth.validateAccountFields(payload);
          if (!check.ok) {
            applyAddUserErrors(check.errors);
            return;
          }
          var err = $("addUserError");
          var btn = $("addUserBtn");
          await RootzLayout.withBusy(btn, async function () {
            try {
              var result = await RootzAuth.createAssistantAccount({
                FirstName: payload.FirstName,
                LastName: payload.LastName,
                Email: payload.Email,
                Phone: payload.Phone,
                TemporaryPassword: payload.Password,
              });
              bootstrap.Modal.getOrCreateInstance($("modalAddUser")).hide();
              showAlert(
                result.Staff.FirstName +
                  " " +
                  result.Staff.LastName +
                  " can sign in as Assistant. Temporary password: " +
                  result.TemporaryPassword,
                "success"
              );
              $("formAddUser").reset();
              $("userRole").value = "Assistant";
              $("userPassword").value = RootzAuth.generateTempPassword();
              await refresh(user);
            } catch (ex) {
              if (ex.fieldErrors) applyAddUserErrors(ex.fieldErrors);
              err.textContent = ex.message || "Could not create the user.";
              err.classList.remove("d-none");
            }
          }, "Processing...");
        });

        document.body.addEventListener("change", async function (event) {
          var select = event.target.closest("[data-role]");
          if (!select) return;
          try {
            await RootzData.updateStaffRole(select.getAttribute("data-role"), select.value);
            showAlert("Role updated.", "success");
            await refresh(user);
          } catch (ex) {
            showAlert(ex.message || "Could not change the role.", "danger");
            await refresh(user);
          }
        });

        $("formEditStaff").addEventListener("submit", async function (event) {
          event.preventDefault();
          var err = $("editStaffError");
          err.classList.add("d-none");
          await RootzLayout.withBusy($("editStaffBtn"), async function () {
            try {
              await RootzData.updateStaffMember($("editStaffId").value, {
                FirstName: $("editFirst").value.trim(),
                LastName: $("editLast").value.trim(),
                Email: $("editEmail").value.trim(),
                Phone: $("editPhone").value.trim(),
              });
              bootstrap.Modal.getOrCreateInstance($("modalEditStaff")).hide();
              showAlert("Staff details updated.", "success");
              await refresh(user);
            } catch (ex) {
              err.textContent = ex.message || "Could not save those details.";
              err.classList.remove("d-none");
            }
          }, "Processing...");
        });

        $("formSetupLogin").addEventListener("submit", async function (event) {
          event.preventDefault();
          var err = $("setupLoginError");
          err.classList.add("d-none");
          await RootzLayout.withBusy($("setupLoginBtn"), async function () {
            try {
              var kind = $("setupKind").value;
              var result =
                kind === "client"
                  ? await RootzAuth.setupClientLogin($("setupStaffId").value, $("setupPassword").value)
                  : await RootzAuth.setupStaffLogin($("setupStaffId").value, $("setupPassword").value);
              var person = result.Staff || result.Customer;
              bootstrap.Modal.getOrCreateInstance($("modalSetupLogin")).hide();
              showAlert(
                person.FirstName +
                  " " +
                  person.LastName +
                  " can now sign in. Temporary password: " +
                  result.TemporaryPassword,
                "success"
              );
              await refresh(user);
            } catch (ex) {
              err.textContent = ex.message || "Could not set up the login.";
              err.classList.remove("d-none");
            }
          }, "Processing...");
        });

        document.body.addEventListener("click", async function (event) {
          var editBtn = event.target.closest("[data-edit-staff]");
          var setupBtn = event.target.closest("[data-setup-login]");
          var setupClientBtn = event.target.closest("[data-setup-client]");
          var staffBtn = event.target.closest("[data-deactivate-staff]");
          var clientBtn = event.target.closest("[data-deactivate-client]");
          var reactivateStaffBtn = event.target.closest("[data-reactivate-staff]");
          var reactivateClientBtn = event.target.closest("[data-reactivate-client]");
          if (editBtn) {
            var staff = findStaff(editBtn.getAttribute("data-edit-staff"));
            if (!staff) return;
            $("editStaffError").classList.add("d-none");
            $("editStaffId").value = staff.StaffID;
            $("editFirst").value = staff.FirstName || "";
            $("editLast").value = staff.LastName || "";
            $("editEmail").value = staff.Email || "";
            $("editPhone").value = staff.Phone || "";
            bootstrap.Modal.getOrCreateInstance($("modalEditStaff")).show();
            return;
          }
          if (setupBtn) {
            var pending = findStaff(setupBtn.getAttribute("data-setup-login"));
            if (!pending) return;
            $("setupLoginError").classList.add("d-none");
            $("setupKind").value = "staff";
            $("setupStaffId").value = pending.StaffID;
            $("setupEmail").value = pending.Email || "";
            $("setupPassword").value = RootzAuth.generateTempPassword();
            bootstrap.Modal.getOrCreateInstance($("modalSetupLogin")).show();
            return;
          }
          if (setupClientBtn) {
            var pendingClient = findClient(setupClientBtn.getAttribute("data-setup-client"));
            if (!pendingClient) return;
            $("setupLoginError").classList.add("d-none");
            $("setupKind").value = "client";
            $("setupStaffId").value = pendingClient.CustomerID;
            $("setupEmail").value = pendingClient.Email || "";
            $("setupPassword").value = RootzAuth.generateTempPassword();
            bootstrap.Modal.getOrCreateInstance($("modalSetupLogin")).show();
            return;
          }
          if (reactivateStaffBtn || reactivateClientBtn) {
            var reactivateBtn = reactivateStaffBtn || reactivateClientBtn;
            await RootzLayout.withBusy(reactivateBtn, async function () {
              try {
                if (reactivateStaffBtn) {
                  await RootzData.reactivateAccount(
                    "Staff",
                    reactivateStaffBtn.getAttribute("data-reactivate-staff")
                  );
                  showAlert("Staff account reactivated.", "success");
                } else {
                  await RootzData.reactivateAccount(
                    "Customer",
                    reactivateClientBtn.getAttribute("data-reactivate-client")
                  );
                  showAlert("Client account reactivated.", "success");
                }
                await refresh(user);
              } catch (ex) {
                showAlert(ex.message || "Could not reactivate the account.", "danger");
              }
            }, "Processing...");
            return;
          }
          var targetBtn = staffBtn || clientBtn;
          if (!targetBtn) return;
          await RootzLayout.withBusy(targetBtn, async function () {
            try {
              if (staffBtn) {
                await RootzData.deactivateAccount("Staff", staffBtn.getAttribute("data-deactivate-staff"));
                showAlert("Staff account deactivated.", "success");
                await refresh(user);
              }
              if (clientBtn) {
                await RootzData.deactivateAccount(
                  "Customer",
                  clientBtn.getAttribute("data-deactivate-client")
                );
                showAlert("Client account deactivated.", "success");
                await refresh(user);
              }
            } catch (ex) {
              showAlert(ex.message || "Could not deactivate the account.", "danger");
            }
          }, "Processing...");
        });
      })
      .catch(function (err) {
        RootzLayout.setPageLoading(false);
        showAlert(err.message || "Could not load user accounts.", "danger");
      });
  });
})();
