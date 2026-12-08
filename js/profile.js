(function () {
  "use strict";

  function $(id) {
    return document.getElementById(id);
  }

  function showAlert(message, kind) {
    if (window.RootzLayout && RootzLayout.toast) RootzLayout.toast(message, kind || "info");
  }

  function fill(user) {
    $("profileRole").value = user.Role;
    $("profileFirst").value = user.FirstName || "";
    $("profileLast").value = user.LastName || "";
    $("profileEmail").value = user.Email || "";
    $("profilePhone").value = user.Phone || "";
  }

  document.addEventListener("DOMContentLoaded", function () {
    RootzLayout.init(["Owner", "Assistant"])
      .then(function (user) {
        if (!user) return;
        fill(user);
        RootzLayout.setPageLoading(false);
        $("formProfile").addEventListener("submit", async function (event) {
          event.preventDefault();
          try {
            await RootzLayout.withBusy($("profileBtn"), async function () {
              var result = await RootzAuth.saveOwnContactDetails({
                FirstName: $("profileFirst").value.trim(),
                LastName: $("profileLast").value.trim(),
                Email: $("profileEmail").value.trim(),
                Phone: $("profilePhone").value.trim(),
              });
              fill(RootzAuth.getCurrentUser());
              if (result.EmailWarning) showAlert(result.EmailWarning, "warning");
              else showAlert("Your details were saved.", "success");
            }, "Processing...");
          } catch (err) {
            showAlert(err.message || "Could not save your details.", "danger");
          }
        });
      })
      .catch(function (err) {
        RootzLayout.setPageLoading(false);
        showAlert(err.message || "Could not load your profile.", "danger");
      });
  });
})();
