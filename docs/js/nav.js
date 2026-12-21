const NAV_ITEMS = [
  { id: "home", label: "Home", href: "/", adminOnly: true },
  { id: "about", label: "About", href: "/about/", adminOnly: true },
  { id: "events", label: "Events", href: "/events/", adminOnly: true },
  { id: "members", label: "Members", href: "/members/", adminOnly: true },
  { id: "laws", label: "Laws", href: "/laws/", adminOnly: true },
  { id: "map", label: "Map", href: "/map/brunsvik/", adminOnly: false },
  { id: "ai", label: "AI", href: "/ai/", adminOnly: false },
];

function ensureSiteHeader({ current = "", isAdmin = false, showLogout = true } = {}) {
  let header = document.getElementById("site-header");
  if (!header) {
    header = document.createElement("header");
    header.id = "site-header";
    header.className = "site-header";
    const mount = document.getElementById("page") || document.getElementById("app") || document.body;
    mount.prepend(header);
  }

  const items = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  const previewQs =
    typeof location !== "undefined" &&
    new URLSearchParams(location.search).get("preview") === "1"
      ? "?preview=1"
      : "";
  const withPreview = (href) => {
    if (!previewQs) return href;
    if (href.startsWith("http")) return href;
    return href.includes("?") ? `${href}&preview=1` : `${href}${previewQs}`;
  };
  header.innerHTML = `
    <a class="site-brand" href="${withPreview(isAdmin ? "/" : "/ai/")}">
      <span class="logo"><img class="logo-flag" src="/images/flag.png" alt="" width="40" height="40"></span>
      <div>
        <strong>Salerno</strong>
        <span>CivMC</span>
      </div>
    </a>
    <nav class="site-nav" aria-label="Main">
      ${items
        .map(
          (item) =>
            `<a href="${withPreview(item.href)}" class="${item.id === current ? "active" : ""}">${item.label}</a>`
        )
        .join("")}
    </nav>
    <div class="site-actions">
      ${
        showLogout
          ? `<button type="button" id="logout-btn" class="ghost">Log out</button>`
          : ""
      }
    </div>
  `;

  const logoutBtn = document.getElementById("logout-btn");
  if (logoutBtn) {
    logoutBtn.onclick = () => {
      clearLoginCode();
      showGate();
    };
  }
}
