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
  // LOCAL_PREVIEW: remove before commit — lets 127.0.0.1 screenshots skip admin gate
  const localPreview =
    typeof location !== "undefined" &&
    (location.hostname === "127.0.0.1" || location.hostname === "localhost") &&
    new URLSearchParams(location.search).get("preview") === "1";
  const admin = localPreview ? true : await isAdminUser();
  if (!admin) {
    setRedirectNotice(
      "Nation pages are admin-only for now. Ask Salerno AI below, or sign in at Admin to preview the site."
    );
    window.location.replace("/ai/");
    return;
  }
  ensureSiteHeader({ current: page.id, isAdmin: true, showLogout: !localPreview });
  await revealNationPage();
}

async function initNationPage() {
  ensureGateMarkup();
  wireGateForm(enterNationSite);

  const localPreview =
    typeof location !== "undefined" &&
    (location.hostname === "127.0.0.1" || location.hostname === "localhost") &&
    new URLSearchParams(location.search).get("preview") === "1";

  if (localPreview || (typeof REQUIRE_LOGIN !== "undefined" && !REQUIRE_LOGIN)) {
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
