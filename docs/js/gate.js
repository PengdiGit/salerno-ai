function ensureGateMarkup() {
  if (document.getElementById("gate")) return;

  const gate = document.createElement("div");
  gate.id = "gate";
  gate.className = "gate";
  gate.hidden = true;
  gate.innerHTML = `
    <form id="gate-form" class="card">
      <div class="brand">
        <span class="logo"><img class="logo-flag" src="/images/flag.png" alt="" width="40" height="40"></span>
        <div>
          <h1>Salerno</h1>
          <p>Enter your Salernite login code</p>
        </div>
      </div>
      <input id="gate-password" type="text" placeholder="SAL-XXXX-XXXX" required autocomplete="off" spellcheck="false">
      <button class="btn" type="submit">Enter</button>
      <p id="gate-status" class="status"></p>
      <p class="status">Get a code in Discord: run <code>/ai-code</code> (Salernites only). The bot shows it in the command reply — it does not DM you.</p>
    </form>
  `;
  document.body.prepend(gate);
}

function showGate(message = "") {
  ensureGateMarkup();
  const gateEl = document.getElementById("gate");
  const pageEl = document.getElementById("page");
  const appEl = document.getElementById("app");
  gateEl.hidden = false;
  if (pageEl) pageEl.hidden = true;
  if (appEl) appEl.hidden = true;
  const status = document.getElementById("gate-status");
  if (status) status.textContent = message;
  document.getElementById("gate-password")?.focus();
}

function hideGate() {
  const gateEl = document.getElementById("gate");
  if (gateEl) gateEl.hidden = true;
}

function wireGateForm(onSuccess) {
  ensureGateMarkup();
  const form = document.getElementById("gate-form");
  if (!form || form.dataset.wired === "1") return;
  form.dataset.wired = "1";

  form.addEventListener("submit", async (e) => {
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
    await onSuccess();
  });
}
