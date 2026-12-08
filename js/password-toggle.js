(function () {
  "use strict";

  function setState(btn, input, visible) {
    var icon = btn.querySelector("i");
    input.type = visible ? "text" : "password";
    if (icon) icon.className = visible ? "fas fa-eye-slash" : "fas fa-eye";
    btn.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    btn.setAttribute("aria-pressed", visible ? "true" : "false");
  }

  function bind(btn) {
    if (btn.getAttribute("data-password-bound")) return;
    var wrap = btn.closest(".password-field");
    var input = wrap && wrap.querySelector("input");
    if (!input) return;
    btn.setAttribute("data-password-bound", "1");
    btn.setAttribute("type", "button");
    setState(btn, input, input.type === "text");
    btn.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      setState(btn, input, input.type === "password");
    });
  }

  function mount(root) {
    (root || document).querySelectorAll(".password-toggle").forEach(bind);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      mount();
    });
  } else {
    mount();
  }

  window.RootzPasswordToggle = { mount: mount };
})();
