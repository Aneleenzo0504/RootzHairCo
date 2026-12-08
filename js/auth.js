/**
 * Supabase Auth session + role gate.
 * getCurrentUser() is the in-memory profile after the session is resolved.
 */
(function (global) {
  "use strict";

  var LOGIN_PAGE = "login.html";
  var STAFF_HOME = "index.html";
  var CLIENT_HOME = "appointments.html";
  var cachedUser = null;
  var resolvePromise = null;

  function homePageFor(user) {
    return user && user.Role === "Client" ? CLIENT_HOME : STAFF_HOME;
  }

  function getAuthClient() {
    if (!global.supabaseClient) {
      throw new Error("Supabase is not available. Load supabase-client.js first.");
    }
    return global.supabaseClient;
  }

  function toSessionUser(record, role) {
    return {
      Role: role,
      StaffID: record.StaffID || null,
      CustomerID: record.CustomerID || null,
      AuthUserID: record.AuthUserID || null,
      FirstName: record.FirstName,
      LastName: record.LastName,
      Email: record.Email,
      Phone: record.Phone,
      IsActive: record.IsActive !== false,
    };
  }

  function getCurrentUser() {
    return cachedUser;
  }

  function setCurrentUser(user) {
    cachedUser = user || null;
    return cachedUser;
  }

  function authRedirectUrl(page) {
    try {
      return new URL(page, global.location.href).href;
    } catch (err) {
      return page;
    }
  }

  function generateTempPassword() {
    var chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    var out = "";
    var i;
    for (i = 0; i < 10; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
    return out + "aA1!";
  }

  function mapAuthError(err) {
    var msg = (err && (err.message || err.error_description)) || String(err || "");
    if (/invalid login/i.test(msg) || /invalid credentials/i.test(msg)) {
      return new Error("Email or password is incorrect.");
    }
    if (/already registered/i.test(msg) || /user already exists/i.test(msg)) {
      return new Error("That email is already in use.");
    }
    if (/email not confirmed/i.test(msg)) {
      return new Error("Confirm your email before signing in, or use Forgot password.");
    }
    return new Error(msg || "Sign-in failed.");
  }

  async function restoreSession(session) {
    if (!session) return;
    await getAuthClient().auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
  }

  async function profileFromAuthUser(authUser, options) {
    options = options || {};
    if (!authUser) return null;
    var found = await RootzData.findAccountByAuth(authUser.id, authUser.email);
    if (!found) return null;
    if (!accountActive(found.Record)) {
      if (options.allowInactive) return toSessionUser(found.Record, found.Role);
      throw new Error("This account has been deactivated. Contact the salon owner.");
    }
    if (found.LinkedByEmail && !found.Record.AuthUserID) {
      try {
        var linked = await RootzData.linkAuthUserId(
          found.Kind,
          found.Kind === "Staff" ? found.Record.StaffID : found.Record.CustomerID,
          authUser.id
        );
        found.Record = linked;
      } catch (linkErr) {
        console.warn("Could not link AuthUserID", linkErr);
      }
    }
    return toSessionUser(found.Record, found.Role);
  }

  function accountActive(record) {
    return !record || record.IsActive !== false;
  }

  async function resolveSessionUser() {
    var client = getAuthClient();
    var result = await client.auth.getSession();
    var session = result && result.data && result.data.session;
    if (!session || !session.user) {
      setCurrentUser(null);
      return null;
    }
    try {
      var user = await profileFromAuthUser(session.user);
      setCurrentUser(user);
      return user;
    } catch (err) {
      await client.auth.signOut();
      setCurrentUser(null);
      throw err;
    }
  }

  function ensureUser() {
    if (resolvePromise) return resolvePromise;
    resolvePromise = resolveSessionUser().then(
      function (user) {
        resolvePromise = null;
        return user;
      },
      function (err) {
        resolvePromise = null;
        throw err;
      }
    );
    return resolvePromise;
  }

  var FLASH_KEY = "rootzhairco_flash";

  function setFlash(kind, message) {
    global.sessionStorage.setItem(
      FLASH_KEY,
      JSON.stringify({ kind: kind || "warning", message: message || "" })
    );
  }

  function consumeFlash() {
    var raw = global.sessionStorage.getItem(FLASH_KEY);
    if (!raw) return null;
    global.sessionStorage.removeItem(FLASH_KEY);
    try {
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  async function requireRole(allowedRoles) {
    try {
      var user = await ensureUser();
      if (!user) {
        global.location.replace(LOGIN_PAGE);
        return null;
      }
      if (!allowedRoles || !allowedRoles.length) return user;
      var role = user.Role;
      var i;
      for (i = 0; i < allowedRoles.length; i++) {
        if (allowedRoles[i] === role) return user;
      }
      setFlash(
        "warning",
        "You don’t have permission to open that page. Required role: " +
          allowedRoles.join(" or ") +
          ". You are signed in as " +
          role +
          "."
      );
      global.location.replace(homePageFor(user));
      return null;
    } catch (err) {
      setFlash("danger", err.message || "Sign in again.");
      global.location.replace(LOGIN_PAGE);
      return null;
    }
  }

  async function logout() {
    try {
      await getAuthClient().auth.signOut();
    } catch (err) {
      console.warn("signOut failed", err);
    }
    setCurrentUser(null);
    try {
      global.sessionStorage.removeItem(FLASH_KEY);
      global.sessionStorage.removeItem("rootzhairco_user");
    } catch (err) {}
    global.location.replace(LOGIN_PAGE);
  }

  async function signInWithPassword(email, password) {
    var client = getAuthClient();
    var result = await client.auth.signInWithPassword({
      email: String(email || "").trim().toLowerCase(),
      password: String(password || ""),
    });
    if (result.error) throw mapAuthError(result.error);
    var authUser = result.data && result.data.user;
    if (!authUser) throw new Error("Sign-in did not return a user.");
    var user;
    try {
      user = await profileFromAuthUser(authUser);
    } catch (err) {
      await client.auth.signOut();
      throw err;
    }
    if (!user) {
      await client.auth.signOut();
      throw new Error("No salon profile is linked to this login. Ask the owner to set up your account.");
    }
    setCurrentUser(user);
    return user;
  }

  async function signUpAuthUser(email, password, meta) {
    var client = getAuthClient();
    var result = await client.auth.signUp({
      email: String(email || "").trim().toLowerCase(),
      password: String(password || ""),
      options: {
        data: meta || {},
        emailRedirectTo: authRedirectUrl("reset.html"),
      },
    });
    if (result.error) throw mapAuthError(result.error);
    var authUser = result.data && result.data.user;
    if (!authUser) throw new Error("Could not create the login account.");
    return {
      User: authUser,
      Session: result.data.session || null,
    };
  }

  function validateAccountFields(data) {
    data = data || {};
    var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    var SA_PHONE = /^0[1-9]\d{8}$/;
    var PERSON_NAME = /^[\p{L}][\p{L}\s'\-]{0,48}[\p{L}]$/u;
    var values = {
      FirstName: String(data.FirstName || "").trim().replace(/\s+/g, " "),
      LastName: String(data.LastName || "").trim().replace(/\s+/g, " "),
      Email: String(data.Email || "").trim().toLowerCase(),
      Phone: String(data.Phone || "").replace(/\s+/g, ""),
      Password: String(data.Password || data.TemporaryPassword || ""),
      PasswordConfirm: data.PasswordConfirm != null ? String(data.PasswordConfirm) : null,
      Role: data.Role || "Assistant",
      Kind: data.Kind === "Staff" ? "Staff" : "Client",
    };
    var errors = {};
    if (!values.FirstName) errors.FirstName = "First name is required.";
    else if (values.FirstName.length < 2 || values.FirstName.length > 50) {
      errors.FirstName = "First name must be 2 to 50 characters.";
    } else if (!PERSON_NAME.test(values.FirstName)) {
      errors.FirstName = "First name may only contain letters, spaces, hyphens and apostrophes.";
    }
    if (!values.LastName) errors.LastName = "Last name is required.";
    else if (values.LastName.length < 2 || values.LastName.length > 50) {
      errors.LastName = "Last name must be 2 to 50 characters.";
    } else if (!PERSON_NAME.test(values.LastName)) {
      errors.LastName = "Last name may only contain letters, spaces, hyphens and apostrophes.";
    }
    if (!values.Email) errors.Email = "Email is required.";
    else if (!EMAIL.test(values.Email)) errors.Email = "Enter a valid email address.";
    if (!values.Phone) errors.Phone = "Phone is required.";
    else if (!SA_PHONE.test(values.Phone)) {
      errors.Phone = "Phone must be a 10-digit SA number starting with 0.";
    }
    if (!values.Password || values.Password.length < 8) {
      errors.Password = "Password must be at least 8 characters.";
    }
    if (values.PasswordConfirm != null && values.Password !== values.PasswordConfirm) {
      errors.PasswordConfirm = "Passwords do not match.";
    }
    return {
      ok: Object.keys(errors).length === 0,
      values: values,
      errors: errors,
    };
  }

  function fieldErrorsError(errors, fallback) {
    var err = new Error(
      errors.Email ||
        errors.Phone ||
        errors.FirstName ||
        errors.LastName ||
        errors.Password ||
        errors.PasswordConfirm ||
        fallback ||
        "Please check the form."
    );
    err.fieldErrors = errors;
    return err;
  }

  async function createLinkedAccount(data) {
    var check = validateAccountFields(data);
    if (!check.ok) throw fieldErrorsError(check.errors);
    var values = check.values;
    if (values.Kind === "Staff") {
      var actor = getCurrentUser();
      if (!actor || actor.Role !== "Owner") {
        throw new Error("Only the owner can add staff accounts.");
      }
    }
    try {
      await RootzData.assertEmailUnused(values.Email, null);
    } catch (dup) {
      throw fieldErrorsError({ Email: dup.message || "That email is already in use." });
    }
    var client = getAuthClient();
    var existing = await client.auth.getSession();
    var priorSession = existing && existing.data && existing.data.session;
    var created;
    try {
      created = await signUpAuthUser(values.Email, values.Password, {
        role: values.Kind === "Staff" ? values.Role : "Client",
        first_name: values.FirstName,
        last_name: values.LastName,
      });
    } catch (authErr) {
      var authMsg = authErr && authErr.message ? authErr.message : "Could not create the login.";
      if (/already in use|already registered/i.test(authMsg)) {
        throw fieldErrorsError({ Email: authMsg });
      }
      throw authErr;
    } finally {
      if (values.Kind === "Staff" && priorSession) await restoreSession(priorSession);
    }
    if (values.Kind === "Staff") {
      var staff = await RootzData.createStaffMember({
        FirstName: values.FirstName,
        LastName: values.LastName,
        Email: values.Email,
        Phone: values.Phone,
        Role: values.Role,
        AuthUserID: created.User.id,
        IsActive: true,
      });
      return {
        Kind: "Staff",
        Staff: staff,
        Password: values.Password,
        Session: created.Session,
      };
    }
    var customer = await RootzData.registerCustomer({
      FirstName: values.FirstName,
      LastName: values.LastName,
      Email: values.Email,
      Phone: values.Phone,
      AuthUserID: created.User.id,
      IsActive: true,
    });
    var user = toSessionUser(customer, "Client");
    if (created.Session) setCurrentUser(user);
    return {
      Kind: "Client",
      Customer: customer,
      User: user,
      Session: created.Session,
      Password: values.Password,
    };
  }

  async function createAssistantAccount(details) {
    details = details || {};
    var result = await createLinkedAccount({
      Kind: "Staff",
      Role: "Assistant",
      FirstName: details.FirstName,
      LastName: details.LastName,
      Email: details.Email,
      Phone: details.Phone,
      Password: details.Password || details.TemporaryPassword,
    });
    return {
      Staff: result.Staff,
      TemporaryPassword: result.Password,
    };
  }

  async function setupStaffLogin(staffId, temporaryPassword) {
    var staffList = await RootzData.getStaff();
    var staff = null;
    var i;
    for (i = 0; i < (staffList || []).length; i++) {
      if (String(staffList[i].StaffID) === String(staffId)) {
        staff = staffList[i];
        break;
      }
    }
    if (!staff) throw new Error("Staff member not found.");
    if (staff.AuthUserID) throw new Error("This person already has a login.");
    if (!staff.Email) throw new Error("This staff member needs an email before a login can be created.");
    var password = String(temporaryPassword || "").trim();
    if (password.length < 8) throw new Error("Temporary password must be at least 8 characters.");
    var client = getAuthClient();
    var existing = await client.auth.getSession();
    var ownerSession = existing && existing.data && existing.data.session;
    var created;
    try {
      created = await signUpAuthUser(staff.Email, password, {
        role: staff.Role,
        first_name: staff.FirstName,
        last_name: staff.LastName,
      });
    } finally {
      if (ownerSession) await restoreSession(ownerSession);
    }
    var updated = await RootzData.updateStaffMember(staff.StaffID, {
      AuthUserID: created.User.id,
    });
    return {
      Staff: updated,
      TemporaryPassword: password,
    };
  }

  async function createAuthUserForCustomer(customer) {
    if (!customer) throw new Error("Client not found.");
    if (customer.AuthUserID) return null;
    if (!customer.Email) throw new Error("This client needs an email before a login can be created.");
    var password = generateTempPassword();
    var client = getAuthClient();
    var existing = await client.auth.getSession();
    var priorSession = existing && existing.data && existing.data.session;
    var created;
    try {
      created = await signUpAuthUser(customer.Email, password, {
        role: "Client",
        first_name: customer.FirstName,
        last_name: customer.LastName,
      });
    } finally {
      if (priorSession) await restoreSession(priorSession);
      else {
        try {
          await client.auth.signOut();
        } catch (signOutErr) {}
      }
    }
    return {
      User: created.User,
      Session: created.Session,
      TemporaryPassword: password,
    };
  }

  async function setupClientLogin(customerId, temporaryPassword) {
    var customers = await RootzData.getCustomers();
    var customer = null;
    var i;
    for (i = 0; i < (customers || []).length; i++) {
      if (String(customers[i].CustomerID) === String(customerId)) {
        customer = customers[i];
        break;
      }
    }
    if (!customer) throw new Error("Client not found.");
    if (customer.AuthUserID) throw new Error("This client already has a login.");
    if (!customer.Email) throw new Error("This client needs an email before a login can be created.");
    var password = String(temporaryPassword || "").trim();
    if (password.length < 8) throw new Error("Temporary password must be at least 8 characters.");
    var client = getAuthClient();
    var existing = await client.auth.getSession();
    var staffSession = existing && existing.data && existing.data.session;
    var created;
    try {
      created = await signUpAuthUser(customer.Email, password, {
        role: "Client",
        first_name: customer.FirstName,
        last_name: customer.LastName,
      });
    } finally {
      if (staffSession) await restoreSession(staffSession);
    }
    var updated = await RootzData.updateCustomer(customer.CustomerID, {
      AuthUserID: created.User.id,
      IsActive: true,
    });
    return {
      Customer: updated,
      TemporaryPassword: password,
    };
  }

  async function registerClientAccount(details) {
    details = details || {};
    return createLinkedAccount({
      Kind: "Client",
      FirstName: details.FirstName,
      LastName: details.LastName,
      Email: details.Email,
      Phone: details.Phone,
      Password: details.Password,
      PasswordConfirm: details.PasswordConfirm,
    });
  }

  async function sendPasswordReset(email) {
    var result = await getAuthClient().auth.resetPasswordForEmail(String(email || "").trim().toLowerCase(), {
      redirectTo: authRedirectUrl("reset.html"),
    });
    if (result.error) throw mapAuthError(result.error);
    return true;
  }

  async function updateOwnPassword(newPassword) {
    var result = await getAuthClient().auth.updateUser({ password: String(newPassword || "") });
    if (result.error) throw mapAuthError(result.error);
    return true;
  }

  async function updateOwnAuthEmail(email) {
    var result = await getAuthClient().auth.updateUser({ email: String(email || "").trim().toLowerCase() });
    if (result.error) throw mapAuthError(result.error);
    return true;
  }

  async function saveOwnContactDetails(fields) {
    var user = getCurrentUser();
    if (!user) throw new Error("Sign in to update your details.");
    fields = fields || {};
    var nextEmail = String(fields.Email || "").trim();
    var updated = await RootzData.updateOwnProfile({
      FirstName: fields.FirstName,
      LastName: fields.LastName,
      Email: nextEmail,
      Phone: fields.Phone,
    });
    var emailWarning = null;
    if (nextEmail && nextEmail.toLowerCase() !== String(user.Email || "").toLowerCase()) {
      try {
        await updateOwnAuthEmail(nextEmail);
      } catch (authErr) {
        emailWarning =
          "Profile saved, but the login email could not be changed: " +
          (authErr.message || authErr);
      }
    }
    setCurrentUser({
      Role: user.Role,
      StaffID: user.StaffID,
      CustomerID: user.CustomerID,
      AuthUserID: user.AuthUserID,
      FirstName: updated.FirstName,
      LastName: updated.LastName,
      Email: updated.Email,
      Phone: updated.Phone,
      IsActive: updated.IsActive !== false,
    });
    return { Record: updated, EmailWarning: emailWarning };
  }

  var api = {
    getCurrentUser: getCurrentUser,
    setCurrentUser: setCurrentUser,
    requireRole: requireRole,
    logout: logout,
    toSessionUser: toSessionUser,
    setFlash: setFlash,
    consumeFlash: consumeFlash,
    homePageFor: homePageFor,
    signInWithPassword: signInWithPassword,
    validateAccountFields: validateAccountFields,
    createLinkedAccount: createLinkedAccount,
    createAssistantAccount: createAssistantAccount,
    setupStaffLogin: setupStaffLogin,
    setupClientLogin: setupClientLogin,
    createAuthUserForCustomer: createAuthUserForCustomer,
    registerClientAccount: registerClientAccount,
    sendPasswordReset: sendPasswordReset,
    updateOwnPassword: updateOwnPassword,
    updateOwnAuthEmail: updateOwnAuthEmail,
    saveOwnContactDetails: saveOwnContactDetails,
    generateTempPassword: generateTempPassword,
    authRedirectUrl: authRedirectUrl,
    ensureUser: ensureUser,
  };

  global.RootzAuth = api;
  global.getCurrentUser = getCurrentUser;
  global.requireRole = requireRole;
})(window);
