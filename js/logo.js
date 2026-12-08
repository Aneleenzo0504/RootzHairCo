/**
 * Shared Rootz Hair Co wordmark. Mounts an inline SVG into [data-logo]
 * so fills can follow CSS variables (--primary-color, --text-primary).
 */
(function (global) {
  "use strict";

  var MARK =
    '<svg class="logo-svg" viewBox="0 0 560 152" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' +
    '<g class="logo-splash" transform="translate(256 76)">' +
    '<path d="M-4-52C16-72 50-62 60-40C82-52 108-24 92-2C118 4 112 38 86 42C102 64 76 88 50 76C44 102 8 104-8 82C-28 98-62 84-58 54C-86 56-96 20-72 6C-94-10-76-42-48-36C-54-64-24-78-4-52Z"/>' +
    '<circle cx="64" cy="-46" r="8"/>' +
    '<circle cx="82" cy="-24" r="4.5"/>' +
    '<circle cx="76" cy="10" r="5"/>' +
    '<circle cx="46" cy="58" r="7"/>' +
    '<circle cx="-6" cy="66" r="4"/>' +
    '<circle cx="-60" cy="34" r="6.5"/>' +
    '<circle cx="-74" cy="4" r="3.5"/>' +
    '<circle cx="-50" cy="-46" r="5"/>' +
    '<circle cx="16" cy="-64" r="4"/>' +
    '<circle cx="94" cy="6" r="3"/>' +
    '<circle cx="-32" cy="58" r="3"/>' +
    "</g>" +
    '<text class="logo-word" x="8" y="112" font-size="88" textLength="498" lengthAdjust="spacing">ROOTZ</text>' +
    '<text class="logo-hair" x="256" y="84" font-size="13" text-anchor="middle">HAIR</text>' +
    '<text class="logo-co" x="512" y="132" font-size="17">CO</text>' +
    "</svg>";

  function mount(root) {
    var nodes = (root || document).querySelectorAll("[data-logo]:not([data-logo-ready])");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      el.setAttribute("role", "img");
      if (!el.getAttribute("aria-label")) {
        el.setAttribute("aria-label", "Rootz Hair Co logo");
      }
      el.innerHTML = MARK;
      el.setAttribute("data-logo-ready", "");
    }
  }

  global.RootzLogo = { mount: mount };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      mount();
    });
  } else {
    mount();
  }
})(window);
