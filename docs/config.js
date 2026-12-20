// Supabase dashboard > Project Settings > API
// The publishable/anon key is meant to be public. NEVER put the secret / service_role key or the Gemini key in here.
const SUPABASE_URL = "https://bntplxlgvgmaddxzbjmw.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJudHBseGxndmdtYWRkeHpiam13Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc0NTEwOTgsImV4cCI6MjExMzAyNzA5OH0._OJ44An1HjvH1OIi3c6sdlH3hEhr_whkQbg6Iot66lI";

const CHAT_URL = `${SUPABASE_URL}/functions/v1/chat`;

// Single admin account for /admin; only the password is typed in the form.
const ADMIN_EMAIL = "admin@salerno-ai.app";

// Web chat uses Salernite login codes from Discord `/ai-code` (ephemeral reply), not DMs or the admin password.
const REQUIRE_LOGIN = true;
