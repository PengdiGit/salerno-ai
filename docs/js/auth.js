const CODE_KEY = "salerno-ai-login-code";
const CODE_RE = /^SAL-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const REDIRECT_NOTICE_KEY = "salerno-redirect-notice";

function getLoginCode() {
  return (localStorage.getItem(CODE_KEY) || "").trim();
}

function setLoginCode(code) {
  localStorage.setItem(CODE_KEY, code.trim().toUpperCase());
}

function clearLoginCode() {
  localStorage.removeItem(CODE_KEY);
}

function isValidCodeFormat(code) {
  return CODE_RE.test((code || "").trim().toUpperCase());
}

function setRedirectNotice(message) {
  sessionStorage.setItem(REDIRECT_NOTICE_KEY, message);
}

function takeRedirectNotice() {
  const msg = sessionStorage.getItem(REDIRECT_NOTICE_KEY) || "";
  sessionStorage.removeItem(REDIRECT_NOTICE_KEY);
  return msg;
}

let _sbClient = null;

function getSupabaseClient() {
  if (_sbClient) return _sbClient;
  if (typeof supabase === "undefined") {
    throw new Error("Supabase JS is not loaded.");
  }
  _sbClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return _sbClient;
}

async function isAdminUser() {
  try {
    const sb = getSupabaseClient();
    const {
      data: { session },
    } = await sb.auth.getSession();
    if (!session) return false;
    const { data: admin } = await sb
      .from("ai_admins")
      .select("user_id")
      .eq("user_id", session.user.id)
      .maybeSingle();
    return Boolean(admin);
  } catch {
    return false;
  }
}
