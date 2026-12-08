/**
 * Shared chrome: logged-in user, active sidebar link, role-based nav.
 */
(function (global) {
  "use strict";

  function initials(first, last) {
    return ((first || "").charAt(0) + (last || "").charAt(0)).toUpperCase();
  }

  function pageBody() {
    return (
      document.querySelector("main .container-fluid") ||
      document.querySelector("#layoutSidenav_content main .container-fluid")
    );
  }

  function skeletonMarkup(page) {
    var cards =
      '<div class="kpi-row">' +
      [0, 1, 2, 3]
        .map(function () {
          return '<div class="rootz-skel rootz-skel-card"></div>';
        })
        .join("") +
      "</div>";
    var rows = "";
    var i;
    for (i = 0; i < 6; i++) rows += '<div class="rootz-skel rootz-skel-row"></div>';
    var table = '<div class="mb-3">' + rows + "</div>";
    var header = '<div class="rootz-skel rootz-skel-title"></div><div class="rootz-skel rootz-skel-sub"></div>';
    if (page === "dashboard") return header + cards + table;
    if (page === "profile") {
      return header + '<div class="rootz-skel rootz-skel-card mb-3"></div><div class="rootz-skel rootz-skel-card"></div>';
    }
    if (page === "clients") {
      return header + '<div class="kpi-row kpi-row-2">' + table + '<div class="rootz-skel rootz-skel-card"></div></div>';
    }
    return header + table;
  }

  function ensureProgress() {
    if (document.getElementById("rootzNavProgress") || !document.body) return;
    var bar = document.createElement("div");
    bar.id = "rootzNavProgress";
    bar.className = "rootz-nav-progress";
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-hidden", "true");
    document.body.appendChild(bar);
  }

  function setNavProgress(state) {
    ensureProgress();
    var bar = document.getElementById("rootzNavProgress");
    if (!bar) return;
    bar.classList.remove("is-waiting", "is-done");
    if (state === "on") {
      bar.classList.add("is-waiting");
    } else if (state === "done") {
      bar.classList.add("is-done");
      global.setTimeout(function () {
        bar.classList.remove("is-done", "is-waiting");
      }, 320);
    }
  }

  function ensureSkeleton() {
    var main = document.querySelector("main");
    var body = pageBody();
    if (body) body.classList.add("rootz-page-body");
    if (!main || document.getElementById("rootzPageSkeleton")) return;
    var sk = document.createElement("div");
    sk.id = "rootzPageSkeleton";
    sk.className = "rootz-skeleton-host";
    sk.setAttribute("aria-hidden", "true");
    sk.innerHTML = skeletonMarkup(document.body.getAttribute("data-page"));
    if (body && body.parentNode === main) main.insertBefore(sk, body);
    else main.insertBefore(sk, main.firstChild);
  }

  function setPageLoading(on) {
    ensureProgress();
    ensureSkeleton();
    var sk = document.getElementById("rootzPageSkeleton");
    var body = pageBody();
    if (document.body) {
      document.body.classList.toggle("rootz-is-loading", !!on);
      document.body.classList.toggle("rootz-data-ready", !on);
      document.body.setAttribute("aria-busy", on ? "true" : "false");
    }
    if (sk) sk.classList.toggle("d-none", !on);
    if (body) {
      body.classList.toggle("is-loading", !!on);
      if (!on) body.classList.add("is-ready");
    }
    setNavProgress(on ? "on" : "done");
  }

  function bindNavProgress() {
    if (document.documentElement.getAttribute("data-nav-progress-bound")) return;
    document.documentElement.setAttribute("data-nav-progress-bound", "1");
    document.addEventListener("click", function (event) {
      if (event.defaultPrevented) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var link = event.target.closest("a[href]");
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      var href = link.getAttribute("href");
      if (!href || href.charAt(0) === "#" || href.indexOf("javascript:") === 0) return;
      try {
        var url = new URL(href, window.location.href);
        if (url.origin !== window.location.origin) return;
        if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      } catch (err) {
        return;
      }
      ensureProgress();
      setNavProgress("on");
      link.classList.add("is-navigating");
      if (document.body) {
        document.body.classList.add("rootz-is-loading");
        document.body.classList.remove("rootz-data-ready");
      }
    });
  }

  function ensureToastHost() {
    var host = document.getElementById("rootzToasts");
    if (!host) {
      host = document.createElement("div");
      host.id = "rootzToasts";
      host.className = "rootz-toasts";
      host.setAttribute("aria-live", "polite");
      document.body.appendChild(host);
    }
    return host;
  }

  function toast(message, kind) {
    if (!message) return;
    var host = ensureToastHost();
    var el = document.createElement("div");
    var tone = kind === "error" ? "danger" : kind || "info";
    el.className = "rootz-toast rootz-toast-" + tone;
    el.textContent = message;
    host.appendChild(el);
    requestAnimationFrame(function () {
      el.classList.add("is-in");
    });
    global.setTimeout(function () {
      el.classList.remove("is-in");
      el.classList.add("is-out");
      global.setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 280);
    }, 3000);
  }

  function emptyState(opts) {
    opts = opts || {};
    var action = "";
    if (opts.href && opts.actionLabel) {
      action = '<a class="btn btn-rootz" href="' + opts.href + '">' + opts.actionLabel + "</a>";
    } else if (opts.action && opts.actionLabel) {
      action =
        '<button type="button" class="btn btn-rootz" data-empty-action="' +
        opts.action +
        '">' +
        opts.actionLabel +
        "</button>";
    }
    return (
      '<div class="rootz-empty">' +
      '<div class="rootz-empty-icon"><i class="fas fa-' +
      (opts.icon || "inbox") +
      '"></i></div>' +
      "<h3>" +
      (opts.title || "Nothing here yet") +
      "</h3>" +
      "<p>" +
      (opts.message || "When there is something to show, it will appear here.") +
      "</p>" +
      action +
      "</div>"
    );
  }

  function emptyRow(colspan, opts) {
    return '<tr><td colspan="' + (colspan || 4) + '">' + emptyState(opts) + "</td></tr>";
  }

  function moveGlassBubble(link, instant) {
    var bubble = document.getElementById("navGlassBubble");
    if (!bubble) return;
    if (!link || link.classList.contains("d-none")) {
      bubble.style.opacity = "0";
      return;
    }
    if (instant) bubble.style.transition = "none";
    bubble.style.top = link.offsetTop + "px";
    bubble.style.height = link.offsetHeight + "px";
    bubble.style.opacity = "1";
    if (instant) {
      requestAnimationFrame(function () {
        bubble.style.transition = "";
      });
    }
  }

  function prepareAppChrome() {
    var toggle = document.getElementById("sidebarToggle");
    var sidebar = document.querySelector(".sidebar");
    if (toggle && sidebar && !toggle.getAttribute("data-shell-bound")) {
      toggle.setAttribute("data-shell-bound", "1");
      toggle.addEventListener("click", function (event) {
        event.preventDefault();
        sidebar.classList.toggle("open");
      });
    }
    if (global.RootzLogo && typeof global.RootzLogo.mount === "function") {
      global.RootzLogo.mount();
    }
    var nav = document.querySelector("aside.sidebar .nav");
    if (nav && !nav.querySelector(".nav-label-salon")) {
      var salon = document.createElement("div");
      salon.className = "nav-label nav-label-salon";
      salon.textContent = "Salon";
      nav.insertBefore(salon, nav.firstChild);
    }
    document.querySelectorAll(".nav a[data-nav], .sb-sidenav-menu .nav-link").forEach(function (link) {
      if (!link.querySelector(".nav-link-label")) {
        var text = "";
        var node;
        for (node = link.firstChild; node; node = node.nextSibling) {
          if (node.nodeType === 3) text += node.textContent;
        }
        text = text.replace(/\s+/g, " ").trim();
        if (text) {
          for (node = link.firstChild; node; ) {
            var next = node.nextSibling;
            if (node.nodeType === 3) link.removeChild(node);
            node = next;
          }
          var span = document.createElement("span");
          span.className = "nav-link-label";
          span.textContent = text;
          link.appendChild(span);
        }
      }
    });
  }

  function moveSegmentBubble(seg) {
    if (!seg) return;
    var bubble = seg.querySelector(".glass-segment-bubble");
    var active = seg.querySelector(".glass-segment-item.is-active");
    if (!bubble || !active) return;
    bubble.style.left = active.offsetLeft + "px";
    bubble.style.width = active.offsetWidth + "px";
  }

  function bindSegments() {
    document.querySelectorAll(".glass-segment").forEach(function (seg) {
      if (!seg.querySelector(".glass-segment-bubble")) {
        var bubble = document.createElement("div");
        bubble.className = "glass-segment-bubble";
        seg.insertBefore(bubble, seg.firstChild);
      }
      moveSegmentBubble(seg);
    });
    global.addEventListener("resize", function () {
      document.querySelectorAll(".glass-segment").forEach(moveSegmentBubble);
    });
  }

  function withBusy(btn, work, label) {
    if (!btn) return Promise.resolve().then(work);
    var prevHtml = btn.innerHTML;
    var prevDisabled = btn.disabled;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.innerHTML =
      '<span class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>' +
      (label || "Processing...");
    return Promise.resolve()
      .then(work)
      .finally(function () {
        btn.disabled = prevDisabled;
        btn.removeAttribute("aria-busy");
        btn.innerHTML = prevHtml;
      });
  }

  function submitButton(event) {
    if (event && event.submitter) return event.submitter;
    var form = event && event.target;
    return form && form.querySelector ? form.querySelector('[type="submit"]') : null;
  }

  function bootLoading() {
    prepareAppChrome();
    bindNavProgress();
    ensureProgress();
    if (document.body && document.body.getAttribute("data-page")) setPageLoading(true);
  }

  if (document.body) bootLoading();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootLoading);
  }

  document.addEventListener("click", function (event) {
    var btn = event.target.closest("[data-empty-action]");
    if (!btn) return;
    var map = {
      "new-appointment": "btnNewAppointment",
      "add-client": "btnAddClient",
      "add-product": "btnAddProduct",
      "new-wedding": "btnNewWedding",
    };
    var target = document.getElementById(map[btn.getAttribute("data-empty-action")]);
    if (target) target.click();
  });

  async function init(allowedRoles) {
    try {
    setPageLoading(true);
    var user = await global.requireRole(allowedRoles || ["Owner", "Assistant", "Client"]);
    if (!user) {
      setPageLoading(false);
      return null;
    }

    var nameEl = document.getElementById("navUserName");
    var roleEl = document.getElementById("navUserRole");
    var avatarEl = document.getElementById("navUserAvatar");
    if (nameEl) nameEl.textContent = user.FirstName + " " + user.LastName;
    if (roleEl) roleEl.textContent = user.Role;
    if (avatarEl) avatarEl.textContent = initials(user.FirstName, user.LastName);

    if (user.Role !== "Owner") {
      document.querySelectorAll('[data-nav="weddings"], [data-nav="users"]').forEach(function (el) {
        el.classList.add("d-none");
      });
    }

    if (user.Role === "Client") {
      document.documentElement.classList.add("client-self-profile");
      ["dashboard", "inventory", "reports", "weddings", "checkout", "users", "profile"].forEach(function (key) {
        document.querySelectorAll('[data-nav="' + key + '"]').forEach(function (el) {
          el.classList.add("d-none");
        });
      });
      document.querySelectorAll('[data-nav="appointments"]').forEach(function (link) {
        var label = link.querySelector(".nav-link-label");
        if (label) label.textContent = "My Appointments";
        else link.innerHTML = link.innerHTML.replace("Appointments", "My Appointments");
      });
      document.querySelectorAll('[data-nav="clients"]').forEach(function (link) {
        var label = link.querySelector(".nav-link-label");
        if (label) label.textContent = "My Profile";
        else link.innerHTML = link.innerHTML.replace("Clients", "My Profile");
      });
      document.querySelectorAll('a[href="profile.html"]').forEach(function (link) {
        if (link.getAttribute("data-nav") === "profile") return;
        link.setAttribute("href", "clients.html");
      });
      var brand = document.querySelector(".brand, .navbar-brand");
      if (brand) brand.setAttribute("href", "appointments.html");
    }

    var greet = document.getElementById("dashGreeting");
    if (greet && user.FirstName) {
      var hour = new Date().getHours();
      var part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
      greet.textContent = "Good " + part + ", " + user.FirstName;
    }

    document.querySelectorAll(".nav-label, .sb-sidenav-menu-heading").forEach(function (heading) {
      var next = heading.nextElementSibling;
      var visible = false;
      while (next && !next.classList.contains("sb-sidenav-menu-heading") && !next.classList.contains("nav-label")) {
        if ((next.classList.contains("nav-link") || next.matches("a[data-nav]")) && !next.classList.contains("d-none")) {
          visible = true;
        }
        next = next.nextElementSibling;
      }
      if (!visible) heading.classList.add("d-none");
    });

    var page = document.body.getAttribute("data-page");
    document.querySelectorAll("[data-nav]").forEach(function (link) {
      if (link.getAttribute("data-nav") === page) {
        link.classList.add("active");
      }
    });
    prepareAppChrome();
    bindSegments();

    document.querySelectorAll("#navLogout, [data-nav-logout]").forEach(function (logoutEl) {
      logoutEl.addEventListener("click", function (event) {
        event.preventDefault();
        global.RootzAuth.logout();
      });
    });

    var flash = global.RootzAuth.consumeFlash();
    if (flash && flash.message) toast(flash.message, flash.kind || "warning");

    return user;
    } catch (err) {
      setPageLoading(false);
      console.error("RootzLayout.init failed", err);
      var nameEl = document.getElementById("navUserName");
      if (nameEl) nameEl.textContent = "Signed in";
      throw err;
    }
  }

  global.RootzLayout = {
    init: init,
    setPageLoading: setPageLoading,
    withBusy: withBusy,
    submitButton: submitButton,
    toast: toast,
    emptyState: emptyState,
    emptyRow: emptyRow,
    refreshSegments: function () {
      document.querySelectorAll(".glass-segment").forEach(moveSegmentBubble);
    },
  };
})(window);
