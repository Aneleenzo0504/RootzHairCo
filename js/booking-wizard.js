/**
 * Shared 4-step appointment wizard used by Appointments and login "Book Here".
 */
(function (global) {
  "use strict";

  var QUICK_DEFAULT = {
    "Very Short": "Buzz Cut",
    Short: "Ear Length (Pixie)",
    Medium: "Chin Length (Bob)",
    Long: "Armpit Length",
    "Extra Long": "Tailbone Length",
  };

  var state = {
    mode: "staff",
    wizardStep: 1,
    calCursor: { year: 0, month: 0 },
    cache: null,
    maps: null,
    modal: null,
    bound: false,
    onCreated: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function isPublic() {
    return state.mode === "public";
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toYmd(year, monthIndex, day) {
    return year + "-" + pad2(monthIndex + 1) + "-" + pad2(day);
  }

  function todayYmd() {
    var now = new Date();
    return toYmd(now.getFullYear(), now.getMonth(), now.getDate());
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

  function normalizePhone(value) {
    return String(value || "").replace(/\D/g, "");
  }

  function setError(message) {
    var box = $("appointmentError");
    if (!box) return;
    if (!message) {
      box.classList.add("d-none");
      box.textContent = "";
      return;
    }
    box.textContent = message;
    box.classList.remove("d-none");
  }

  function fillSelect(select, items, getValue, getLabel) {
    if (!select) return;
    select.innerHTML = (items || [])
      .map(function (item) {
        return '<option value="' + getValue(item) + '">' + getLabel(item) + "</option>";
      })
      .join("");
  }

  function selectedServiceDuration() {
    var service = state.maps.services[$("apptService").value];
    return service ? Number(service.Duration) : 60;
  }

  function resetCalendarMonth() {
    var now = new Date();
    state.calCursor.year = now.getFullYear();
    state.calCursor.month = now.getMonth();
  }

  function updateServiceHint() {
    var service = state.maps.services[$("apptService").value];
    if ($("apptServiceHint")) {
      $("apptServiceHint").textContent = service
        ? service.Duration + " min · R" + Number(service.Price).toFixed(2)
        : "";
    }
    refreshBookingCalendar();
  }

  function refreshBookingCalendar() {
    var grid = $("apptCalendarGrid");
    var label = $("calMonthLabel");
    if (!grid || !label) return;
    var year = state.calCursor.year;
    var month = state.calCursor.month;
    var today = todayYmd();
    var selected = $("apptDate").value;
    var duration = selectedServiceDuration();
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
    for (i = 0; i < startPad; i++) html += '<span class="booking-cal-day is-outside"></span>';
    for (var day = 1; day <= daysInMonth; day++) {
      var ymd = toYmd(year, month, day);
      var isPast = ymd < today;
      var isBooked =
        !isPast &&
        RootzData.isDateFullyBooked(state.cache.appointments, state.cache.staff, ymd, duration);
      var classes = ["booking-cal-day"];
      var title = "";
      var disabled = false;
      if (isPast) {
        classes.push("is-past");
        disabled = true;
      } else if (isBooked) {
        classes.push("is-booked");
        disabled = true;
        title = "Fully booked — no availability.";
      } else {
        classes.push("is-available");
      }
      if (ymd === today) classes.push("is-today");
      if (ymd === selected) classes.push("is-selected");
      html +=
        '<span class="booking-cal-day-wrap"' +
        (title ? ' title="' + title + '"' : "") +
        '><button type="button" class="' +
        classes.join(" ") +
        '" data-date="' +
        ymd +
        '"' +
        (disabled ? " disabled" : "") +
        (title ? ' title="' + title + '"' : "") +
        ">" +
        day +
        "</button></span>";
    }
    grid.innerHTML = html;
    if (
      selected &&
      (selected < today ||
        RootzData.isDateFullyBooked(
          state.cache.appointments,
          state.cache.staff,
          selected,
          duration
        ))
    ) {
      $("apptDate").value = "";
      grid.querySelectorAll(".is-selected").forEach(function (btn) {
        btn.classList.remove("is-selected");
      });
    }
  }

  async function hasStaffConflict(staffId, date, time, duration, ignoreId) {
    var result = await RootzData.checkAppointmentConflict(staffId, date, time, duration);
    var conflicts = (result.conflicts || []).filter(function (item) {
      return item.AppointmentID !== ignoreId;
    });
    if (result.hasConflict && conflicts.length) {
      var other = conflicts[0];
      var stylist = state.maps.staff[staffId];
      var name = stylist ? stylist.FirstName + " " + stylist.LastName : "This stylist";
      return (
        name +
        " is already booked at " +
        other.AppointmentTime +
        " on " +
        other.AppointmentDate +
        "."
      );
    }
    return "";
  }

  function syncHairLength(lengthLabel, fromQuick) {
    var cards = document.querySelectorAll("#modalAppointment .hair-card");
    var quickBtns = document.querySelectorAll("#modalAppointment .hair-quick");
    var selectedCard = null;
    cards.forEach(function (card) {
      if (card.getAttribute("data-length") === lengthLabel) selectedCard = card;
    });
    if (!selectedCard && fromQuick && QUICK_DEFAULT[fromQuick]) {
      lengthLabel = QUICK_DEFAULT[fromQuick];
      cards.forEach(function (card) {
        if (card.getAttribute("data-length") === lengthLabel) selectedCard = card;
      });
    }
    if (!selectedCard) return;
    var quick = selectedCard.getAttribute("data-quick");
    $("apptHairLength").value = selectedCard.getAttribute("data-length");
    cards.forEach(function (card) {
      var sameQuick = card.getAttribute("data-quick") === quick;
      card.classList.toggle("is-selected", card === selectedCard);
      card.classList.toggle("in-range", sameQuick);
    });
    quickBtns.forEach(function (btn) {
      btn.classList.toggle("is-selected", btn.getAttribute("data-quick") === quick);
    });
  }

  function goToStep(step) {
    state.wizardStep = step;
    document.querySelectorAll("#modalAppointment .wizard-pane").forEach(function (pane) {
      pane.classList.toggle("d-none", Number(pane.getAttribute("data-pane")) !== step);
    });
    document.querySelectorAll("#modalAppointment .wizard-step").forEach(function (el, index) {
      var n = index + 1;
      el.classList.toggle("is-active", n === step);
      el.classList.toggle("is-done", n < step);
    });
    if ($("btnWizardBack")) $("btnWizardBack").classList.toggle("d-none", step === 1);
    if ($("btnWizardNext")) $("btnWizardNext").classList.toggle("d-none", step === 4);
    if ($("btnSaveAppointment")) $("btnSaveAppointment").classList.toggle("d-none", step !== 4);
    if (step === 2) refreshBookingCalendar();
    if (step === 3) refreshClientInfo();
    if (step === 4) fillConfirmation();
  }

  function isWalkInSelected() {
    return $("apptCustomer") && $("apptCustomer").value === "__walkin__";
  }

  function customerById(id) {
    if (state.maps.customers[id]) return state.maps.customers[id];
    var i;
    for (i = 0; i < (state.cache.customers || []).length; i++) {
      if (String(state.cache.customers[i].CustomerID) === String(id)) return state.cache.customers[i];
    }
    return null;
  }

  function refreshClientInfo() {
    var walkin = $("walkinFields");
    var preview = $("clientInfoPreview");
    var wrap = $("customerFieldWrap");
    if (isPublic()) {
      if (wrap) wrap.classList.add("d-none");
      if (walkin) walkin.classList.remove("d-none");
      if (preview) preview.classList.add("d-none");
      return;
    }
    if (isWalkInSelected()) {
      if (walkin) walkin.classList.remove("d-none");
      if (preview) preview.classList.add("d-none");
      return;
    }
    if (walkin) walkin.classList.add("d-none");
    if (preview) preview.classList.remove("d-none");
    var customer = customerById($("apptCustomer") && $("apptCustomer").value);
    if ($("infoName")) $("infoName").textContent = customer ? customer.FirstName + " " + customer.LastName : "—";
    if ($("infoEmail")) $("infoEmail").textContent = customer ? customer.Email : "—";
    if ($("infoPhone")) $("infoPhone").textContent = customer ? customer.Phone : "—";
  }

  function publicName() {
    return (($("walkinFirst").value || "").trim() + " " + ($("walkinLast").value || "").trim()).trim();
  }

  function fillConfirmation() {
    var customer = $("apptCustomer") ? customerById($("apptCustomer").value) : null;
    var staff = state.maps.staff[$("apptStaff").value];
    var service = state.maps.services[$("apptService").value];
    var useWalkin = isPublic() || isWalkInSelected();
    var rows = [
      ["Hair length", $("apptHairLength").value || "—"],
      ["Service", service ? service.ServiceName + " (" + service.Duration + " min)" : "—"],
      [
        "Date & time",
        $("apptDate").value && $("apptTime").value
          ? formatWhen($("apptDate").value, $("apptTime").value)
          : "—",
      ],
      ["Stylist", staff ? staff.FirstName + " " + staff.LastName : "—"],
      ["Client", useWalkin ? publicName() || "New client" : customer ? customer.FirstName + " " + customer.LastName : "—"],
      [
        "Contact",
        useWalkin
          ? normalizePhone($("walkinPhone").value) + " · " + ($("walkinEmail").value || "").trim()
          : customer
            ? customer.Phone + " · " + customer.Email
            : "—",
      ],
      ["Notes", ($("apptNotes") && $("apptNotes").value) || "None"],
    ];
    if ($("confirmSummary")) {
      $("confirmSummary").innerHTML = rows
        .map(function (row) {
          return "<dt>" + row[0] + "</dt><dd>" + row[1] + "</dd>";
        })
        .join("");
    }
  }

  function validatePublicDetails() {
    var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    var SA_PHONE = /^0[1-9]\d{8}$/;
    var first = ($("walkinFirst").value || "").trim();
    var last = ($("walkinLast").value || "").trim();
    var email = ($("walkinEmail").value || "").trim();
    var phone = normalizePhone($("walkinPhone").value);
    if (!first || !last || !email || !phone) {
      setError("Enter your first name, last name, email and phone.");
      return false;
    }
    if (!EMAIL.test(email)) {
      setError("Enter a valid email address.");
      return false;
    }
    if (!SA_PHONE.test(phone)) {
      setError("Phone must be a 10-digit SA number starting with 0.");
      return false;
    }
    return true;
  }

  function validateStep(step) {
    setError("");
    if (step === 1) {
      if (!$("apptHairLength").value) {
        setError("Select a hair length to continue.");
        return false;
      }
      if (!$("apptService").value) {
        setError("Select a service to continue.");
        return false;
      }
    }
    if (step === 2) {
      if (!$("apptStaff").value || !$("apptDate").value || !$("apptTime").value) {
        setError("Choose a stylist, date and time.");
        return false;
      }
      if ($("apptDate").value < todayYmd()) {
        setError("Choose a date that is today or later.");
        return false;
      }
      if (
        RootzData.isDateFullyBooked(
          state.cache.appointments,
          state.cache.staff,
          $("apptDate").value,
          selectedServiceDuration()
        )
      ) {
        setError("Fully booked — no availability.");
        return false;
      }
    }
    if (step === 3) {
      if (isPublic()) return validatePublicDetails();
      if (!$("apptCustomer").value) {
        setError("Select a client.");
        return false;
      }
      if (isWalkInSelected()) {
        if (
          !($("walkinFirst").value || "").trim() ||
          !($("walkinLast").value || "").trim() ||
          !($("walkinEmail").value || "").trim() ||
          !normalizePhone($("walkinPhone").value)
        ) {
          setError("Enter the walk-in client's name, email and phone.");
          return false;
        }
      }
    }
    return true;
  }

  function applyPublicChrome() {
    var title = $("modalAppointmentTitle");
    if (title) title.textContent = isPublic() ? "Book your first visit" : "New Appointment";
    if (isPublic()) {
      if ($("customerFieldWrap")) $("customerFieldWrap").classList.add("d-none");
      if ($("clientInfoPreview")) $("clientInfoPreview").classList.add("d-none");
      if ($("walkinFields")) $("walkinFields").classList.remove("d-none");
    }
  }

  function open() {
    setError("");
    if ($("formAppointment")) $("formAppointment").reset();
    if ($("apptNotes")) $("apptNotes").value = "";
    if ($("apptHairLength")) $("apptHairLength").value = "";
    document.querySelectorAll("#modalAppointment .hair-card, #modalAppointment .hair-quick").forEach(function (el) {
      el.classList.remove("is-selected", "in-range");
    });
    if ($("walkinFirst")) $("walkinFirst").value = "";
    if ($("walkinLast")) $("walkinLast").value = "";
    if ($("walkinEmail")) $("walkinEmail").value = "";
    if ($("walkinPhone")) $("walkinPhone").value = "";
    if (state.mode === "client" && state.cache.user && $("apptCustomer")) {
      $("apptCustomer").value = state.cache.user.CustomerID;
      $("apptCustomer").disabled = true;
    }
    applyPublicChrome();
    resetCalendarMonth();
    updateServiceHint();
    goToStep(1);
    if (state.modal) state.modal.show();
  }

  async function onCreate(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    setError("");
    var serviceId = $("apptService").value;
    var staffId = $("apptStaff").value;
    var date = $("apptDate").value;
    var time = $("apptTime").value;
    var service = state.maps.services[serviceId];
    var duration = service ? Number(service.Duration) : 60;
    var hairLength = $("apptHairLength") ? $("apptHairLength").value : "";
    var notes = $("apptNotes") ? $("apptNotes").value : "";
    try {
      var conflict = await hasStaffConflict(staffId, date, time, duration, null);
      if (conflict) {
        setError(conflict);
        return;
      }
      await RootzLayout.withBusy($("btnSaveAppointment"), async function () {
        var booked;
        if (isPublic()) {
          booked = await RootzData.bookPublicFirstVisit({
            FirstName: ($("walkinFirst").value || "").trim(),
            LastName: ($("walkinLast").value || "").trim(),
            Email: ($("walkinEmail").value || "").trim(),
            Phone: normalizePhone($("walkinPhone").value),
            ServiceID: serviceId,
            StaffID: staffId,
            AppointmentDate: date,
            AppointmentTime: time,
            Duration: duration,
            HairLength: hairLength,
            Notes: notes,
          });
        } else {
          var customerId =
            state.mode === "client" && state.cache.user
              ? state.cache.user.CustomerID
              : $("apptCustomer").value;
          if (state.mode !== "client" && isWalkInSelected()) {
            var createdClient = await RootzData.createCustomer({
              FirstName: ($("walkinFirst").value || "").trim(),
              LastName: ($("walkinLast").value || "").trim(),
              Email: ($("walkinEmail").value || "").trim(),
              Phone: normalizePhone($("walkinPhone").value),
            });
            customerId = createdClient.CustomerID;
            state.cache.customers.push(createdClient);
            state.maps.customers[createdClient.CustomerID] = createdClient;
            if ($("apptCustomer")) {
              var opt = document.createElement("option");
              opt.value = createdClient.CustomerID;
              opt.textContent = createdClient.FirstName + " " + createdClient.LastName;
              $("apptCustomer").appendChild(opt);
              $("apptCustomer").value = createdClient.CustomerID;
            }
          }
          booked = await RootzData.createAppointment({
            CustomerID: customerId,
            ServiceID: serviceId,
            StaffID: staffId,
            AppointmentDate: date,
            AppointmentTime: time,
            Duration: duration,
            Notes: notes,
            HairLength: hairLength,
            Status: "Pending",
          });
        }
        if (state.modal) state.modal.hide();
        if (typeof state.onCreated === "function") await state.onCreated(booked, { isPublic: isPublic() });
      }, "Processing...");
    } catch (err) {
      setError(err.message || String(err));
    }
  }

  function ensureMarkup() {
    if ($("modalAppointment")) return;
    var host = document.createElement("div");
    host.innerHTML =
      '<div class="modal fade" id="modalAppointment" tabindex="-1" aria-labelledby="modalAppointmentTitle" aria-hidden="true">' +
      '<div class="modal-dialog modal-dialog-centered modal-xl"><div class="modal-content rootz-modal">' +
      '<form id="formAppointment"><input type="hidden" id="apptHairLength" value="" />' +
      '<div class="modal-header"><h2 class="modal-title" id="modalAppointmentTitle">New Appointment</h2>' +
      '<button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>' +
      '<div class="modal-body"><div class="wizard-steps" aria-label="Booking steps">' +
      '<div class="wizard-step is-active" data-step-label="1"><span class="wizard-num">1</span><span class="wizard-caption">Length &amp; service</span></div>' +
      '<div class="wizard-line"></div>' +
      '<div class="wizard-step" data-step-label="2"><span class="wizard-num">2</span><span class="wizard-caption">Date &amp; time</span></div>' +
      '<div class="wizard-line"></div>' +
      '<div class="wizard-step" data-step-label="3"><span class="wizard-num">3</span><span class="wizard-caption">Your information</span></div>' +
      '<div class="wizard-line"></div>' +
      '<div class="wizard-step" data-step-label="4"><span class="wizard-num">4</span><span class="wizard-caption">Confirmation</span></div>' +
      "</div>" +
      '<div class="alert alert-danger d-none" id="appointmentError" role="alert"></div>' +
      '<section class="wizard-pane" data-pane="1">' +
      '<h3 class="wizard-pane-title">Select hair length</h3>' +
      '<p class="text-muted small mb-3">Choose a detailed length. The matching category button below highlights with it.</p>' +
      '<div class="hair-length-board">' +
      '<div class="hair-group"><div class="hair-group-label">Short</div>' +
      '<button type="button" class="hair-card" data-length="Buzz Cut" data-quick="Very Short"><span class="hair-silhouette hair-buzz" aria-hidden="true"></span><span class="hair-card-name">Buzz Cut</span></button>' +
      '<button type="button" class="hair-card" data-length="Ear Length (Pixie)" data-quick="Short"><span class="hair-silhouette hair-pixie" aria-hidden="true"></span><span class="hair-card-name">Ear Length (Pixie)</span></button></div>' +
      '<div class="hair-group"><div class="hair-group-label">Medium</div>' +
      '<button type="button" class="hair-card" data-length="Chin Length (Bob)" data-quick="Medium"><span class="hair-silhouette hair-bob" aria-hidden="true"></span><span class="hair-card-name">Chin Length (Bob)</span></button>' +
      '<button type="button" class="hair-card" data-length="Shoulder Length (Lob)" data-quick="Medium"><span class="hair-silhouette hair-lob" aria-hidden="true"></span><span class="hair-card-name">Shoulder Length (Lob)</span></button></div>' +
      '<div class="hair-group"><div class="hair-group-label">Long</div>' +
      '<button type="button" class="hair-card" data-length="Armpit Length" data-quick="Long"><span class="hair-silhouette hair-armpit" aria-hidden="true"></span><span class="hair-card-name">Armpit Length</span></button>' +
      '<button type="button" class="hair-card" data-length="Mid-Back Length" data-quick="Long"><span class="hair-silhouette hair-midback" aria-hidden="true"></span><span class="hair-card-name">Mid-Back Length</span></button></div>' +
      '<div class="hair-group"><div class="hair-group-label">Extra Long</div>' +
      '<button type="button" class="hair-card" data-length="Tailbone Length" data-quick="Extra Long"><span class="hair-silhouette hair-tailbone" aria-hidden="true"></span><span class="hair-card-name">Tailbone Length</span></button></div>' +
      "</div>" +
      '<div class="hair-quick-row" role="group" aria-label="Quick hair length">' +
      '<button type="button" class="hair-quick" data-quick="Very Short">Very Short</button>' +
      '<button type="button" class="hair-quick" data-quick="Short">Short</button>' +
      '<button type="button" class="hair-quick" data-quick="Medium">Medium</button>' +
      '<button type="button" class="hair-quick" data-quick="Long">Long</button>' +
      '<button type="button" class="hair-quick" data-quick="Extra Long">Extra Long</button></div>' +
      '<h3 class="wizard-pane-title mt-4">Service</h3>' +
      '<label class="form-label" for="apptService">Select a service</label>' +
      '<select class="form-select" id="apptService"></select>' +
      '<div class="form-text" id="apptServiceHint"></div></section>' +
      '<section class="wizard-pane d-none" data-pane="2">' +
      '<h3 class="wizard-pane-title">Choose date &amp; time</h3>' +
      '<div class="mb-3"><label class="form-label" for="apptStaff">Stylist</label><select class="form-select" id="apptStaff"></select></div>' +
      '<div class="mb-3"><label class="form-label" for="apptDate">Date</label><input type="hidden" id="apptDate" />' +
      '<div class="booking-calendar" id="apptCalendar"><div class="booking-cal-nav">' +
      '<button type="button" class="booking-cal-nav-btn" id="calPrev" aria-label="Previous month"><i class="fas fa-chevron-left"></i></button>' +
      '<span class="booking-cal-label" id="calMonthLabel"></span>' +
      '<button type="button" class="booking-cal-nav-btn" id="calNext" aria-label="Next month"><i class="fas fa-chevron-right"></i></button></div>' +
      '<div class="booking-cal-weekdays" aria-hidden="true"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div>' +
      '<div class="booking-cal-grid" id="apptCalendarGrid"></div></div></div>' +
      '<div class="mb-0"><label class="form-label" for="apptTime">Time</label><input class="form-control" type="time" id="apptTime" /></div></section>' +
      '<section class="wizard-pane d-none" data-pane="3"><h3 class="wizard-pane-title">Your information</h3>' +
      '<div class="mb-3" id="customerFieldWrap"><label class="form-label" for="apptCustomer">Client</label><select class="form-select" id="apptCustomer"></select></div>' +
      '<div class="row g-3 mb-3 d-none" id="walkinFields">' +
      '<div class="col-sm-6"><label class="form-label" for="walkinFirst">First name</label><input class="form-control" id="walkinFirst" autocomplete="given-name" minlength="2" maxlength="50" pattern="[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\\s\'\\-]{0,48}[A-Za-zÀ-ÿ]" title="Letters, spaces, hyphens and apostrophes only (2–50 characters)" /></div>' +
      '<div class="col-sm-6"><label class="form-label" for="walkinLast">Last name</label><input class="form-control" id="walkinLast" autocomplete="family-name" minlength="2" maxlength="50" pattern="[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\\s\'\\-]{0,48}[A-Za-zÀ-ÿ]" title="Letters, spaces, hyphens and apostrophes only (2–50 characters)" /></div>' +
      '<div class="col-sm-6"><label class="form-label" for="walkinEmail">Email</label><input class="form-control" id="walkinEmail" type="email" autocomplete="email" /></div>' +
      '<div class="col-sm-6"><label class="form-label" for="walkinPhone">Phone</label><input class="form-control" id="walkinPhone" maxlength="10" inputmode="numeric" /><div class="form-text">10-digit SA number, starting with 0.</div></div></div>' +
      '<div class="row g-3 mb-3" id="clientInfoPreview">' +
      '<div class="col-sm-6"><div class="detail-label">Name</div><div id="infoName">—</div></div>' +
      '<div class="col-sm-6"><div class="detail-label">Email</div><div id="infoEmail">—</div></div>' +
      '<div class="col-sm-6"><div class="detail-label">Phone</div><div id="infoPhone">—</div></div></div>' +
      '<div><label class="form-label" for="apptNotes">Notes</label><textarea class="form-control" id="apptNotes" rows="2" placeholder="Optional requests or sensitivities"></textarea></div></section>' +
      '<section class="wizard-pane d-none" data-pane="4"><h3 class="wizard-pane-title">Confirmation</h3>' +
      '<p class="text-muted small">Check the details, then confirm to place the booking as Pending.</p>' +
      '<dl class="confirm-list" id="confirmSummary"></dl></section></div>' +
      '<div class="modal-footer justify-content-between">' +
      '<button type="button" class="btn btn-outline-secondary" id="btnWizardBack">Back</button>' +
      '<div class="d-flex gap-2"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Close</button>' +
      '<button type="button" class="btn btn-rootz" id="btnWizardNext">Continue</button>' +
      '<button type="submit" class="btn btn-rootz d-none" id="btnSaveAppointment">Confirm booking</button></div></div>' +
      "</form></div></div></div>";
    document.body.appendChild(host.firstChild);
  }

  function fillCatalogSelects() {
    var user = state.cache.user;
    var activeServices = (state.cache.services || []).filter(function (s) {
      return s.IsActive !== false;
    });
    var activeStaff = (state.cache.staff || []).filter(function (s) {
      return s.IsActive;
    });
    fillSelect($("apptService"), activeServices, function (s) { return s.ServiceID; }, function (s) { return s.ServiceName; });
    fillSelect($("apptStaff"), activeStaff, function (s) { return s.StaffID; }, function (s) {
      return s.FirstName + " " + s.LastName + " (" + s.Role + ")";
    });
    if (!isPublic() && $("apptCustomer")) {
      var activeCustomers = (state.cache.customers || []).filter(function (c) {
        if (user && user.Role === "Client") return String(c.CustomerID) === String(user.CustomerID);
        return c.IsActive !== false;
      });
      fillSelect($("apptCustomer"), activeCustomers, function (c) { return c.CustomerID; }, function (c) {
        return c.FirstName + " " + c.LastName;
      });
      if (state.mode === "staff" && $("apptCustomer") && !$("apptCustomer").querySelector('option[value="__walkin__"]')) {
        var walkinOpt = document.createElement("option");
        walkinOpt.value = "__walkin__";
        walkinOpt.textContent = "+ New walk-in client";
        $("apptCustomer").insertBefore(walkinOpt, $("apptCustomer").firstChild);
      }
    }
    (state.cache.staff || []).forEach(function (s) { state.maps.staff[s.StaffID] = s; });
    (state.cache.services || []).forEach(function (s) { state.maps.services[s.ServiceID] = s; });
    (state.cache.customers || []).forEach(function (c) { state.maps.customers[c.CustomerID] = c; });
  }

  function bind() {
    if (state.bound) return;
    $("formAppointment").addEventListener("submit", onCreate);
    $("btnWizardNext").addEventListener("click", function () {
      if (!validateStep(state.wizardStep)) return;
      goToStep(state.wizardStep + 1);
    });
    $("btnWizardBack").addEventListener("click", function () {
      setError("");
      goToStep(Math.max(1, state.wizardStep - 1));
    });
    $("apptService").addEventListener("change", updateServiceHint);
    if ($("apptCustomer")) $("apptCustomer").addEventListener("change", refreshClientInfo);
    document.querySelectorAll("#modalAppointment .hair-card").forEach(function (card) {
      card.addEventListener("click", function () {
        syncHairLength(card.getAttribute("data-length"));
      });
    });
    document.querySelectorAll("#modalAppointment .hair-quick").forEach(function (btn) {
      btn.addEventListener("click", function () {
        syncHairLength(QUICK_DEFAULT[btn.getAttribute("data-quick")], btn.getAttribute("data-quick"));
      });
    });
    $("calPrev").addEventListener("click", function () {
      if (state.calCursor.month === 0) {
        state.calCursor.month = 11;
        state.calCursor.year -= 1;
      } else {
        state.calCursor.month -= 1;
      }
      refreshBookingCalendar();
    });
    $("calNext").addEventListener("click", function () {
      if (state.calCursor.month === 11) {
        state.calCursor.month = 0;
        state.calCursor.year += 1;
      } else {
        state.calCursor.month += 1;
      }
      refreshBookingCalendar();
    });
    $("apptCalendarGrid").addEventListener("click", function (event) {
      var btn = event.target.closest(".booking-cal-day");
      if (!btn || btn.disabled || btn.classList.contains("is-outside")) return;
      $("apptDate").value = btn.getAttribute("data-date");
      refreshBookingCalendar();
    });
    state.bound = true;
  }

  async function init(options) {
    options = options || {};
    state.mode = options.mode || "staff";
    state.cache = options.cache || { appointments: [], customers: [], staff: [], services: [], user: null };
    state.maps = options.maps || { customers: {}, staff: {}, services: {} };
    state.onCreated = options.onCreated || null;
    ensureMarkup();
    if (global.bootstrap && $("modalAppointment")) {
      state.modal = bootstrap.Modal.getOrCreateInstance($("modalAppointment"));
    }
    if (!state.cache.staff.length || !state.cache.services.length) {
      var packed = await Promise.all([
        RootzData.getStaff(),
        RootzData.getServices(),
        RootzData.getAppointments().catch(function () { return []; }),
      ]);
      state.cache.staff = packed[0] || [];
      state.cache.services = packed[1] || [];
      state.cache.appointments = packed[2] || [];
    }
    fillCatalogSelects();
    applyPublicChrome();
    resetCalendarMonth();
    bind();
    refreshBookingCalendar();
    return state;
  }

  global.RootzBookingWizard = {
    init: init,
    open: open,
    refreshCalendar: refreshBookingCalendar,
    hasStaffConflict: hasStaffConflict,
    todayYmd: todayYmd,
  };
})(window);
