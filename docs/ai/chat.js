const HISTORY_KEY = "salerno-ai-history";
const PENDING_KEY = "salerno-ai-pending";
const MAX_HISTORY = 12;

const messagesEl = document.getElementById("messages");
const welcomeEl = document.getElementById("welcome");
const form = document.getElementById("chat-form");
const input = document.getElementById("input");
const sendBtn = document.getElementById("send-btn");
const gateEl = document.getElementById("gate");
const appEl = document.getElementById("app");
const noticeEl = document.getElementById("notice");

let history = loadHistory();
let busy = false;
let isAdmin = false;

function loadHistory() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function saveHistory() {
  sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-MAX_HISTORY)));
}

function renderMarkdown(text) {
  const html = DOMPurify.sanitize(marked.parse(text, { breaks: true }));
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html;
  for (const a of wrapper.querySelectorAll("a")) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  for (const img of wrapper.querySelectorAll("img")) {
    const src = img.getAttribute("src") || "";
    if (!/^images\/[\w./-]+$/.test(src) || src.includes("..")) {
      img.remove();
      continue;
    }
    const storageUrl = `${SUPABASE_URL}/storage/v1/object/public/${src}`;
    img.src = storageUrl;
    img.dataset.localSrc = src;
    img.loading = "lazy";
    const link = document.createElement("a");
    link.href = storageUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "img-link";
    img.replaceWith(link);
    link.appendChild(img);
  }
  return wrapper.innerHTML;
}

messagesEl.addEventListener("error", (e) => {
  const img = e.target;
  if (img.tagName !== "IMG") return;
  const local = img.dataset.localSrc;
  if (local && img.getAttribute("src") !== local) {
    img.src = local;
    img.closest(".img-link")?.setAttribute("href", local);
    return;
  }
  (img.closest(".img-link") || img).remove();
}, true);

function addMessage(role, text) {
  welcomeEl.hidden = true;
  const row = document.createElement("div");
  row.className = `msg ${role}`;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (role === "user") bubble.textContent = text;
  else bubble.innerHTML = renderMarkdown(text);
  row.appendChild(bubble);
  messagesEl.appendChild(row);
  scrollToBottom();
  return bubble;
}

function addSources(bubble, sources) {
  if (!sources?.length) return;
  const box = document.createElement("div");
  box.className = "sources";
  box.textContent = "Sources: ";
  sources.forEach((s, i) => {
    const a = document.createElement("a");
    a.href = s.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = s.title || new URL(s.url).hostname;
    box.appendChild(a);
    if (i < sources.length - 1) box.append(" · ");
  });
  bubble.appendChild(box);
}

function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function setBusy(value) {
  busy = value;
  sendBtn.disabled = value;
  input.disabled = value;
  if (!value) input.focus();
}

function loadPending() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
    return saved && saved.askId && saved.question ? saved : null;
  } catch {
    return null;
  }
}

function savePending(pending) {
  if (!pending) sessionStorage.removeItem(PENDING_KEY);
  else sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
}

function chatHeaders(code) {
  return {
    "Content-Type": "application/json",
    apikey: SUPABASE_ANON_KEY,
    "x-salerno-code": code,
  };
}

function showAnswer(bubble, answer) {
  bubble.classList.remove("typing", "error");
  bubble.innerHTML = renderMarkdown(answer);
  scrollToBottom();
}

function finishAnswer(bubble, answer, sources) {
  const last = history[history.length - 1];
  if (!last || last.role !== "model" || last.text !== answer) {
    history.push({ role: "model", text: answer });
    saveHistory();
  }
  showAnswer(bubble, answer);
  addSources(bubble, sources);
  savePending(null);
}

function isTerminalAskError(message) {
  return /login code|Missing login|gone|cut off|busy right now|had a problem|No answer|Slow down|knowledge base|rephrasing/i.test(message || "");
}

async function pollAsk(askId, code, bubble) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    let res;
    try {
      res = await fetch(CHAT_URL, {
        method: "POST",
        headers: chatHeaders(code),
        body: JSON.stringify({ poll: askId, code }),
      });
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 800));
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) {
      clearLoginCode();
      showGate("That login code is invalid or revoked.");
      throw new Error("Your login code was rejected. Enter a new one.");
    }
    if (res.status === 404) throw new Error(data.error || "That question is gone. Ask again.");
    if (!res.ok) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      continue;
    }
    if (data.answer) showAnswer(bubble, data.answer);
    if (data.status === "done") {
      if (!data.answer) throw new Error("No answer came back. Try rephrasing your question.");
      finishAnswer(bubble, data.answer, data.sources || []);
      return;
    }
    if (data.status === "error") throw new Error(data.error || "The answer was cut off. Try again.");
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  throw new Error("The answer is taking too long. Ask again.");
}

async function followAnswer(askId, code, bubble, restart) {
  if (!restart) {
    try {
      await pollAsk(askId, code, bubble);
      return;
    } catch (err) {
      if (!/gone/i.test(err.message || "")) throw err;
    }
  }

  const res = await fetch(CHAT_URL, {
    method: "POST",
    headers: chatHeaders(code),
    body: JSON.stringify({ messages: history.slice(-MAX_HISTORY), code, ask_id: askId }),
  });

  if (res.status === 401 || res.status === 403) {
    clearLoginCode();
    showGate("That login code is invalid or revoked.");
    throw new Error("Your login code was rejected. Enter a new one.");
  }
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    await pollAsk(askId, code, bubble);
    return;
  }
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Request failed (${res.status})`);
  }

  try {
    const { answer, sources } = await readAnswerStream(res, bubble);
    if (!answer) {
      await pollAsk(askId, code, bubble);
      return;
    }
    finishAnswer(bubble, answer, sources);
  } catch (err) {
    if (loadPending()?.askId === askId) {
      bubble.classList.add("typing");
      if (!bubble.textContent.trim()) {
        bubble.innerHTML = '<span class="dots"><span></span><span></span><span></span></span>';
      }
      await pollAsk(askId, code, bubble);
      return;
    }
    throw err;
  }
}

async function readAnswerStream(res, bubble) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let answer = "";
  let sources = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.text) {
        answer += msg.text;
        showAnswer(bubble, answer);
      }
      if (msg.sources) sources = msg.sources;
      if (msg.error) throw new Error(msg.error);
    }
  }
  return { answer, sources };
}

async function ask(question, resume) {
  if (busy || (!resume && !question.trim())) return;
  setBusy(true);

  const pending = resume || null;
  const text = (pending?.question || question).trim();
  if (!pending) {
    history.push({ role: "user", text });
    saveHistory();
    addMessage("user", text);
  }

  const bubble = addMessage("model", "");
  bubble.classList.add("typing");
  bubble.innerHTML = '<span class="dots"><span></span><span></span><span></span></span>';

  const askId = pending?.askId || crypto.randomUUID();
  savePending({ askId, question: text });

  try {
    const code = getLoginCode();
    if (!code) {
      showGate("Enter your login code.");
      throw new Error("Missing login code.");
    }

    // Leaving the page can drop the stream. The server keeps going, so pick the answer back up.
    await followAnswer(askId, code, bubble, !pending);
  } catch (err) {
    const message = err.message || "Something went wrong.";
    if (loadPending()?.askId === askId && !isTerminalAskError(message)) {
      bubble.classList.remove("error");
      bubble.classList.add("typing");
      bubble.innerHTML = '<span class="dots"><span></span><span></span><span></span></span>';
      setTimeout(() => resumePendingAsk(), 1000);
      return;
    }
    if (!resume) history.pop();
    bubble.classList.remove("typing");
    bubble.classList.add("error");
    bubble.textContent = message;
    savePending(null);
  } finally {
    setBusy(false);
    scrollToBottom();
  }
}

function resumePendingAsk() {
  const pending = loadPending();
  if (!pending || busy || !getLoginCode()) return;
  const last = history[history.length - 1];
  if (last?.role === "model") {
    savePending(null);
    return;
  }
  if (last?.role !== "user" || last.text !== pending.question) {
    history.push({ role: "user", text: pending.question });
    saveHistory();
    addMessage("user", pending.question);
  }
  const lastRow = messagesEl.lastElementChild;
  if (lastRow?.classList.contains("model") && (lastRow.querySelector(".typing") || lastRow.querySelector(".error"))) {
    lastRow.remove();
  }
  ask(pending.question, pending);
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = input.value;
  input.value = "";
  autoResize();
  ask(q);
});

input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    form.requestSubmit();
  }
});

function autoResize() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 160) + "px";
}
input.addEventListener("input", autoResize);

for (const btn of document.querySelectorAll(".suggestion")) {
  btn.addEventListener("click", () => ask(btn.textContent));
}

document.getElementById("clear-btn").addEventListener("click", () => {
  history = [];
  saveHistory();
  savePending(null);
  for (const el of messagesEl.querySelectorAll(".msg")) el.remove();
  welcomeEl.hidden = false;
  input.focus();
});

function showChatGate(message = "") {
  appEl.hidden = true;
  gateEl.hidden = false;
  document.getElementById("gate-status").textContent = message;
  document.getElementById("gate-password").focus();
}

async function showApp() {
  gateEl.hidden = true;
  appEl.hidden = false;
  isAdmin = await isAdminUser();
  ensureSiteHeader({
    current: "ai",
    isAdmin,
    showLogout: typeof REQUIRE_LOGIN === "undefined" ? true : REQUIRE_LOGIN,
  });
  const notice = takeRedirectNotice();
  if (notice) {
    noticeEl.hidden = false;
    noticeEl.textContent = notice;
  } else {
    noticeEl.hidden = true;
  }
  input.focus();
  resumePendingAsk();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") resumePendingAsk();
});
window.addEventListener("pageshow", () => resumePendingAsk());

// Prefer shared showGate name used by auth/nav logout
window.showGate = showChatGate;

document.getElementById("gate-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pw = document.getElementById("gate-password");
  const status = document.getElementById("gate-status");
  const code = pw.value.trim().toUpperCase();
  status.textContent = "Checking...";
  if (!isValidCodeFormat(code)) {
    status.textContent = "Codes look like SAL-XXXX-XXXX.";
    return;
  }
  setLoginCode(code);
  pw.value = "";
  await showApp();
});

for (const m of history) addMessage(m.role, m.text);

(async () => {
  if (typeof REQUIRE_LOGIN !== "undefined" && !REQUIRE_LOGIN) {
    await showApp();
    return;
  }
  if (getLoginCode()) await showApp();
  else showChatGate();
})();
