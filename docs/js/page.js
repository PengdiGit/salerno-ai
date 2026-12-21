/**
 * Bootstrap for nation pages: code gate + admin-only preview.
 * Set window.SALERNO_PAGE = { id: "home"|"about"|... } before loading this file.
 */
async function revealNationPage() {
  const pageEl = document.getElementById("page");
  hideGate();
  if (pageEl) pageEl.hidden = false;
}

async function enterNationSite() {
  const page = window.SALERNO_PAGE || { id: "home" };
  const admin = await isAdminUser();
  if (!admin) {
    setRedirectNotice(
      "Nation pages are admin-only for now. Ask Salerno AI below, or sign in at Admin to preview the site."
    );
    window.location.replace("/ai/");
    return;
  }
  ensureSiteHeader({ current: page.id, isAdmin: true, showLogout: true });
  await revealNationPage();
}

async function initNationPage() {
  ensureGateMarkup();
  wireGateForm(enterNationSite);

  if (typeof REQUIRE_LOGIN !== "undefined" && !REQUIRE_LOGIN) {
    await enterNationSite();
    return;
  }

  if (getLoginCode()) {
    await enterNationSite();
  } else {
    showGate();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  initNationPage();
});
