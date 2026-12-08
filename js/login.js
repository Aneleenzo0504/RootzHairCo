(function () {
  "use strict";

  function el(id) {
    return document.getElementById(id);
  }

  function showPanel(which) {
    ["loginCard", "forgotCard", "loginBookedCard"].forEach(function (id) {
      if (el(id)) el(id).classList.toggle("d-none", id !== which);
    });
  }

  function setAlert(id, message, kind) {
    var box = el(id);
    if (!box) return;
    box.textContent = message || "";
    box.className = "alert alert-" + (kind || "danger") + (message ? "" : " d-none");
    if (!message) box.classList.add("d-none");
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

  async function handleLogin(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    var email = (el("loginEmail").value || "").trim();
    var password = el("loginPassword").value || "";
    if (!email || !password) {
      setAlert("loginAlert", "Enter your email and password to sign in.");
      return;
    }
    setAlert("loginAlert", "");
    try {
      await RootzLayout.withBusy(el("loginBtn"), async function () {
        var user = await RootzAuth.signInWithPassword(email, password);
        window.location.replace(RootzAuth.homePageFor(user));
      }, "Signing in...");
    } catch (err) {
      setAlert("loginAlert", err.message || "Could not sign in.");
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    var flash = RootzAuth.consumeFlash();
    if (flash && flash.message) {
      setAlert("loginAlert", flash.message, flash.kind === "danger" ? "danger" : "warning");
    }

    var formLogin = el("formLogin");
    formLogin.addEventListener("submit", function (event) {
      event.preventDefault();
      event.stopPropagation();
    });
    el("loginBtn").addEventListener("click", handleLogin);
    formLogin.addEventListener("keydown", function (event) {
      if (event.key !== "Enter") return;
      var field = event.target && event.target.id;
      if (field !== "loginEmail" && field !== "loginPassword") return;
      handleLogin(event);
    });

    el("forgotLink").addEventListener("click", function (event) {
      event.preventDefault();
      showPanel("forgotCard");
    });
    el("forgotBack").addEventListener("click", function () {
      showPanel("loginCard");
    });
    el("formForgot").addEventListener("submit", async function (event) {
      event.preventDefault();
      setAlert("forgotAlert", "");
      try {
        await RootzLayout.withBusy(el("forgotBtn"), async function () {
          await RootzAuth.sendPasswordReset(el("forgotEmail").value);
          setAlert("forgotAlert", "If that email has an account, a reset link is on its way.", "success");
        }, "Processing...");
      } catch (err) {
        setAlert("forgotAlert", err.message || "Could not send a reset link.");
      }
    });

    if (el("bookedBack")) {
      el("bookedBack").addEventListener("click", function () {
        showPanel("loginCard");
      });
    }

    RootzBookingWizard.init({
      mode: "public",
      onCreated: function (result) {
        var appt = result && result.Appointment;
        var customer = result && result.Customer;
        var confirm = el("bookConfirmText");
        if (confirm && appt) {
          confirm.textContent =
            "Hi " +
            (customer ? customer.FirstName : "") +
            ", you’re booked on " +
            formatWhen(appt.AppointmentDate, appt.AppointmentTime) +
            (customer && customer.Email ? " for " + customer.Email : "") +
            ". A client profile has been created. A booking confirmation was logged.";
        }
        showPanel("loginBookedCard");
      },
    }).catch(function (err) {
      console.error("Could not load the booking wizard", err);
    });

    el("loginRegisterLink").addEventListener("click", function (event) {
      event.preventDefault();
      RootzBookingWizard.open();
    });
  });
})();
