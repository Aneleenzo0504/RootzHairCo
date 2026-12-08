/**
 * Supabase browser client. Paste the project URL and anon key from
 * Project Settings → API, then keep this file loaded before js/data.js.
 *
 * `const` at the top of a classic <script> is not a window global, so the
 * client is assigned to window.supabaseClient for js/data.js.
 */
(function (global) {
  var SUPABASE_URL = "https://mkvhwqktpwkrqotfqdmt.supabase.co";
  var SUPABASE_ANON_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1rdmh3cWt0cHdrcnFvdGZxZG10Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcxNDA4NzksImV4cCI6MjEwMjcxNjg3OX0.Ubzl_DE2FBEZ1dAyjN9eiZxBO2e6vnP-vtXW32vqiw0";

  if (!global.supabase || typeof global.supabase.createClient !== "function") {
    console.error(
      "supabase-client: the Supabase JS SDK did not load. Check the CDN <script> above this file."
    );
    return;
  }

  global.SUPABASE_URL = SUPABASE_URL;
  global.SUPABASE_ANON_KEY = SUPABASE_ANON_KEY;
  global.supabaseClient = global.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
})(typeof window !== "undefined" ? window : globalThis);
