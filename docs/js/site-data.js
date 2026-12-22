/**
 * Public nation-site data helpers (events, laws, government roster).
 * Requires config.js + supabase-js already loaded.
 */
function getSiteClient() {
  if (!window.__salernoSb) {
    window.__salernoSb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return window.__salernoSb;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatEventWhen(ev) {
  if (!ev.starts_at) return ev.status === "past" ? "Past" : "TBA";
  const d = new Date(ev.starts_at);
  const opts = { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" };
  const hasTime = !/T00:00:00/.test(ev.starts_at) && d.getUTCHours() + d.getUTCMinutes() > 0;
  let s = d.toLocaleDateString("en-GB", opts);
  if (hasTime) {
    s +=
      " · " +
      d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) +
      " UTC";
  }
  return s;
}

async function loadSiteEvents() {
  const sb = getSiteClient();
  const { data, error } = await sb
    .from("site_events")
    .select("id, title, body, starts_at, ends_at, status, location, discord_url, sort_key")
    .order("sort_key", { ascending: true })
    .order("starts_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return data || [];
}

async function loadInForceLaws() {
  const sb = getSiteClient();
  const { data, error } = await sb.rpc("get_in_force_laws");
  if (error) throw error;
  return data || [];
}

async function loadGovernmentRoster() {
  const sb = getSiteClient();
  const { data, error } = await sb.rpc("get_government_roster");
  if (error) throw error;
  return data || { found: false };
}

async function loadNationMembers() {
  const sb = getSiteClient();
  const { data, error } = await sb
    .from("site_members")
    .select("display_name, citizenship_rank, rank_order, notes")
    .order("rank_order", { ascending: false })
    .order("display_name", { ascending: true });
  if (error) throw error;
  return data || [];
}

/**
 * Parse Discord government guide markdown into { office, userId, name, blurb } rows.
 */
function parseGovernmentRoster(payload) {
  if (!payload?.found || !payload.content) return { rows: [], meta: payload };
  const profiles = payload.profiles || {};
  const rows = [];
  const lines = payload.content.split("\n");
  let section = "";

  for (const line of lines) {
    const sec = line.match(/^\S*\s*\*\*([A-Z][^*]+)\*\*\s*$/);
    if (sec && !line.includes("<@")) {
      section = sec[1].trim();
      continue;
    }
    const m = line.match(/\*\*the\s+([^:*]+):\*\*\s*<@!?(\d+)>/i);
    if (!m) continue;
    const office = m[1].trim().replace(/\s+/g, " ");
    const userId = m[2];
    const name = profiles[userId] && profiles[userId] !== "TBD" ? profiles[userId] : null;
    rows.push({
      section,
      office,
      userId,
      name: name || "—",
      unresolved: !name,
    });
  }

  return {
    rows,
    meta: {
      title: payload.title,
      updated_at: payload.updated_at,
      source_ref: payload.source_ref,
    },
  };
}

function renderEventsList(container, events, { emptyText = "No events posted yet." } = {}) {
  if (!events.length) {
    container.innerHTML = `<p class="tag">${escapeHtml(emptyText)}</p>`;
    return;
  }
  const upcoming = events.filter((e) => e.status === "upcoming");
  const past = events.filter((e) => e.status === "past");
  const chunks = [];

  function block(label, list) {
    if (!list.length) return;
    chunks.push(`<h2>${escapeHtml(label)}</h2><div class="split-list">`);
    for (const ev of list) {
      const loc = ev.location ? ` · ${escapeHtml(ev.location)}` : "";
      const link = ev.discord_url
        ? `<p><a href="${escapeHtml(ev.discord_url)}" target="_blank" rel="noopener noreferrer">Discord</a></p>`
        : "";
      chunks.push(`
        <article class="plain-block">
          <p class="meta">${escapeHtml(ev.status)} · ${escapeHtml(formatEventWhen(ev))}${loc}</p>
          <h3>${escapeHtml(ev.title)}</h3>
          <p>${escapeHtml(ev.body || "")}</p>
          ${link}
        </article>
      `);
    }
    chunks.push("</div>");
  }

  block("Upcoming", upcoming);
  block("Past", past);
  container.innerHTML = chunks.join("");
}

function renderLawsList(container, laws) {
  if (!laws.length) {
    container.innerHTML = `<p class="tag">No in-force laws found in the knowledge sync.</p>`;
    return;
  }
  container.innerHTML = laws
    .map((law) => {
      const links = [];
      if (law.document_url) {
        links.push(
          `<a href="${escapeHtml(law.document_url)}" target="_blank" rel="noopener noreferrer">Google Doc</a>`
        );
      }
      if (law.discord_url) {
        links.push(
          `<a href="${escapeHtml(law.discord_url)}" target="_blank" rel="noopener noreferrer">Discord</a>`
        );
      }
      const tags = law.tags ? `<p class="tag">${escapeHtml(law.tags)}</p>` : "";
      return `
        <article class="plain-block">
          <h3>${escapeHtml(law.title)}</h3>
          ${tags}
          <p>${links.join(" · ") || "No document link in sync."}</p>
        </article>
      `;
    })
    .join("");
}

function renderNationMembers(container, members) {
  if (!members.length) {
    container.innerHTML = `<p class="tag">No citizenship-ranked members are listed yet.</p>`;
    return;
  }

  let lastRank = "";
  const body = members
    .map((member) => {
      let sectionRow = "";
      if (member.citizenship_rank !== lastRank) {
        lastRank = member.citizenship_rank;
        sectionRow = `<tr class="roster-section"><td colspan="3">${escapeHtml(member.citizenship_rank)}</td></tr>`;
      }
      return `${sectionRow}<tr><td>${escapeHtml(member.display_name)}</td><td>${escapeHtml(member.citizenship_rank)}</td><td>${escapeHtml(member.notes || "")}</td></tr>`;
    })
    .join("");

  container.innerHTML = `
    <table class="roster member-roster">
      <thead><tr><th>Name</th><th>Rank</th><th>Notes</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
  `;
}

function renderMembersTable(container, parsed) {
  if (!parsed.rows.length) {
    container.innerHTML = `<p class="tag">Could not parse the government roster.</p>`;
    return;
  }
  let lastSection = "";
  const body = parsed.rows
    .map((r) => {
      let sectionRow = "";
      if (r.section && r.section !== lastSection) {
        lastSection = r.section;
        sectionRow = `<tr class="roster-section"><td colspan="3">${escapeHtml(r.section)}</td></tr>`;
      }
      const note = r.unresolved ? "Confirm name in Discord" : "";
      return `${sectionRow}<tr><td>${escapeHtml(r.office)}</td><td>${escapeHtml(r.name)}</td><td>${escapeHtml(note)}</td></tr>`;
    })
    .join("");

  container.innerHTML = `
    <table class="roster">
      <thead><tr><th>Office</th><th>Holder</th><th>Notes</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
  `;
}
