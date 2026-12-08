(function () {
  "use strict";

  function el(id) {
    return document.getElementById(id);
  }

  function setAlert(message, kind) {
    var box = el("resetAlert");
    if (!box) return;
    box.textContent = message || "";
    box.className = "alert alert-" + (kind || "danger") + (message ? "" : " d-none");
    if (!message) box.classList.add("d-none");
  }

  document.addEventListener("DOMContentLoaded", function () {
    var ready = false;
    if (window.supabaseClient) {
      window.supabaseClient.auth.onAuthStateChange(function (event) {
        if (event === "PASSWORD_RECOVERY") ready = true;
      });
      window.supabaseClient.auth.getSession().then(function (res) {
        if (res && res.data && res.data.session) ready = true;
      });
    }

    el("formReset").addEventListener("submit", async function (event) {
      event.preventDefault();
      setAlert("");
      var password = el("resetPassword").value;
      var confirm = el("resetPasswordConfirm").value;
      if (!password || password.length < 8) {
        setAlert("Password must be at least 8 characters.");
        return;
      }
      if (password !== confirm) {
        setAlert("Passwords do not match.");
        return;
      }
      var session = window.supabaseClient
        ? await window.supabaseClient.auth.getSession()
        : null;
      if (!ready && !(session && session.data && session.data.session)) {
        setAlert("Open this page from the reset link in your email.");
        return;
      }
      try {
        await RootzLayout.withBusy(el("resetBtn"), async function () {
          await RootzAuth.updateOwnPassword(password);
          RootzAuth.setFlash("success", "Password updated. Sign in with your new password.");
          await RootzAuth.logout();
        }, "Processing...");
      } catch (err) {
        setAlert(err.message || "Could not update the password.");
      }
    });
  });
})();
