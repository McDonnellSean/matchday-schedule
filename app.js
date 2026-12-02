"use strict";

const ESPN = "https://site.api.espn.com/apis/site/v2/sports";
const CACHE_KEY = "matchday-cache-v4";
const FILTER_LIMITS = { all: 30, ucl: 20, epl: 20, lakers: 15, arsenal: 15, realmadrid: 15 };

const COMP = {
  nba: { label: "NBA", sport: "basketball", slug: "basketball/nba" },
  epl: { label: "Premier League", sport: "soccer", slug: "soccer/eng.1" },
  laliga: { label: "La Liga", sport: "soccer", slug: "soccer/esp.1" },
  ucl: { label: "Champions League", sport: "soccer", slug: "soccer/uefa.champions" },
};

let state = { games: [], filter: "all", updatedAt: null };

function futureOnly(events) {
  const cutoff = Date.now() - 4 * 60 * 60 * 1000;
  return events
    .filter((e) => e.date && new Date(e.date).getTime() >= cutoff)
    .sort((a, b) => new Date(a.date) - new Date(b.date));
}

function toGame(e, compKey, tags) {
  const comp = (e.competitions && e.competitions[0]) || {};
  const venue = comp.venue && comp.venue.fullName ? comp.venue.fullName : "";
  const competitors = comp.competitors || [];
  const names = competitors.map((c) => (c.team && c.team.displayName) || "");
  const sport = COMP[compKey].sport;
  const side = (which) => {
    const c = competitors.find((x) => x.homeAway === which) || {};
    const t = c.team || {};
    const logo = t.logo || (t.id ? `https://a.espncdn.com/i/teamlogos/${sport === "basketball" ? "nba" : "soccer"}/500/${t.id}.png` : "");
    return { name: t.shortDisplayName || t.displayName || "", logo };
  };
  return {
    id: e.id,
    date: e.date,
    title: e.name || names.filter(Boolean).join(" vs "),
    compKey,
    comp: COMP[compKey].label,
    sport,
    venue,
    tags,
    home: side("home"),
    away: side("away"),
  };
}

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

async function loadSoccerLeague(slug) {
  const year = new Date().getFullYear();
  const byId = new Map();
  await Promise.all(
    [year, year + 1].map(async (y) => {
      try {
        const data = await fetchJSON(`${ESPN}/soccer/${slug}/scoreboard?dates=${y}&limit=1000`);
        (data.events || []).forEach((e) => byId.set(e.id, e));
      } catch (err) { /* one year failing should not kill the league */ }
    })
  );
  return [...byId.values()];
}

function teamNames(e) {
  const comp = (e.competitions && e.competitions[0]) || {};
  return (comp.competitors || []).map((c) => (c.team && c.team.displayName) || "");
}

function tagsFor(e, base) {
  const tags = new Set(base);
  const names = teamNames(e);
  if (names.includes("Arsenal")) tags.add("arsenal");
  if (names.includes("Real Madrid")) tags.add("realmadrid");
  return [...tags];
}

async function loadAll() {
  const [lakersData, eng, esp, uclEvents] = await Promise.all([
    fetchJSON(`${ESPN}/basketball/nba/teams/13/schedule`).catch(() => null),
    loadSoccerLeague("eng.1").catch(() => []),
    loadSoccerLeague("esp.1").catch(() => []),
    loadSoccerLeague("uefa.champions").catch(() => []),
  ]);

  const byId = new Map();
  const add = (game) => {
    const prev = byId.get(game.id);
    if (prev) {
      game.tags = [...new Set([...prev.tags, ...game.tags])];
    }
    byId.set(game.id, game);
  };

  if (lakersData) {
    futureOnly(lakersData.events || []).slice(0, 40)
      .forEach((e) => add(toGame(e, "nba", ["lakers", "basketball"])));
  }
  futureOnly(eng).forEach((e) => {
    const game = toGame(e, "epl", tagsFor(e, ["soccer", "epl"]));
    // Non-Arsenal league matches belong to the Premier League filter only,
    // so they don't flood the All games timeline.
    if (!teamNames(e).includes("Arsenal")) game.eplOnly = true;
    add(game);
  });
  futureOnly(esp).forEach((e) => {
    if (teamNames(e).includes("Real Madrid")) add(toGame(e, "laliga", tagsFor(e, ["soccer"])));
  });
  futureOnly(uclEvents).forEach((e) => add(toGame(e, "ucl", tagsFor(e, ["soccer", "ucl"]))));

  const games = [...byId.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
  return { games, updatedAt: Date.now() };
}

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const fullDayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });

function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
function daysFromNow(dateStr) {
  return Math.round((startOfDay(new Date(dateStr)) - startOfDay(new Date())) / 86400000);
}
function relLabel(dateStr) {
  const days = daysFromNow(dateStr);
  if (days <= 0) return "Today";
  if (days === 1) return "Tomorrow";
  return "In " + days + " days";
}
function dayHeading(dateStr) {
  const days = daysFromNow(dateStr);
  if (days <= 0) return "Today";
  if (days === 1) return "Tomorrow";
  return fullDayFmt.format(new Date(dateStr));
}

function gameCard(g, hero) {
  const d = new Date(g.date);
  const icon = g.sport === "basketball" ? "🏀" : "⚽";
  return `<article class="game-card sport-${g.sport} comp-${g.compKey}${hero ? " hero" : ""}" data-id="${g.id}" role="button" tabindex="0" aria-label="Game details">
    <div class="comp-row"><span class="comp comp-${g.compKey}">${g.comp}</span><span class="details-hint">Details ›</span></div>
    <div class="matchup">
      <div class="side">
        ${g.away && g.away.logo ? `<img class="team-logo" src="${g.away.logo}" alt="" loading="lazy" onerror="this.style.display='none'">` : ""}
        <span class="team-name">${g.away ? g.away.name : g.title}</span>
      </div>
      <span class="at">at</span>
      <div class="side">
        ${g.home && g.home.logo ? `<img class="team-logo" src="${g.home.logo}" alt="" loading="lazy" onerror="this.style.display='none'">` : ""}
        <span class="team-name">${g.home ? g.home.name : ""}</span>
      </div>
    </div>
    <div class="meta"><span class="when">${relLabel(g.date)} · ${dayFmt.format(d)} · ${timeFmt.format(d)}</span>${g.venue ? `<br>${g.venue}` : ""}</div>
  </article>`;
}

function filteredGames() {
  const f = state.filter;
  const limit = FILTER_LIMITS[f] || 20;
  if (f === "all") return state.games.filter((g) => !g.eplOnly).slice(0, limit);
  return state.games.filter((g) => g.tags.includes(f)).slice(0, limit);
}

function render() {
  // Next up: soonest game involving one of Sean's teams (any filter).
  const favGames = state.games.filter((g) => g.tags.includes("lakers") || g.tags.includes("arsenal") || g.tags.includes("realmadrid"));
  if (favGames.length) {
    document.getElementById("nextUp").hidden = false;
    document.getElementById("nextUpCard").innerHTML = gameCard(favGames[0], true);
  }

  const games = filteredGames();
  const el = document.getElementById("timeline");
  if (!games.length) {
    el.innerHTML = '<p class="status">No upcoming games for this filter.</p>';
  } else {
    let html = "";
    let lastDay = null;
    for (const g of games) {
      const day = startOfDay(new Date(g.date));
      if (day !== lastDay) {
        if (lastDay !== null) html += "</div>";
        html += `<h3 class="day-heading">${dayHeading(g.date)}</h3><div class="game-list">`;
        lastDay = day;
      }
      html += gameCard(g, false);
    }
    html += "</div>";
    el.innerHTML = html;
  }

  if (state.updatedAt) {
    document.getElementById("updatedAt").textContent =
      "Updated " + new Date(state.updatedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " · Schedules from ESPN";
  }
}

// ---------- Game detail view ----------
const detailCache = {}; // Last good summary per game, used only if a fresh fetch fails.
let currentDetailId = null;

function detailSection(title, inner) {
  return `<div class="detail-section"><h3>${title}</h3>${inner}</div>`;
}

function openDetail(g) {
  currentDetailId = String(g.id);
  document.querySelector(".filter-bar").hidden = true;
  document.querySelector("main").hidden = true;
  document.querySelector("footer").hidden = true;
  document.getElementById("detailView").hidden = false;
  window.scrollTo(0, 0);
  const d = new Date(g.date);
  document.getElementById("detailContent").innerHTML = `
    <div class="detail-head">
      <div class="comp-row"><span class="comp comp-${g.compKey}">${g.comp}</span></div>
      <div class="matchup">
        <div class="side">${g.away && g.away.logo ? `<img class="team-logo big" src="${g.away.logo}" alt="">` : ""}<span class="team-name">${g.away ? g.away.name : g.title}</span></div>
        <span class="at">at</span>
        <div class="side">${g.home && g.home.logo ? `<img class="team-logo big" src="${g.home.logo}" alt="">` : ""}<span class="team-name">${g.home ? g.home.name : ""}</span></div>
      </div>
      <p class="meta"><span class="when">${relLabel(g.date)} · ${dayFmt.format(d)} · ${timeFmt.format(d)}</span>${g.venue ? `<br>${g.venue}` : ""}</p>
    </div>
    <div id="detailSections"><p class="status">Loading game details…</p></div>`;
  loadDetailSections(g);
}

function closeDetail() {
  currentDetailId = null;
  document.getElementById("detailView").hidden = true;
  document.querySelector(".filter-bar").hidden = false;
  document.querySelector("main").hidden = false;
  document.querySelector("footer").hidden = false;
}

document.getElementById("backBtn").addEventListener("click", closeDetail);
document.addEventListener("click", (ev) => {
  const card = ev.target.closest(".game-card[data-id]");
  if (!card) return;
  const g = state.games.find((x) => String(x.id) === card.dataset.id);
  if (g) openDetail(g);
});

async function loadDetailSections(g) {
  const box = document.getElementById("detailSections");
  if (!box) return;
  const requestedId = String(g.id);
  try {
    // Fresh fetch every time a game is opened, so newly posted lineups,
    // injuries and odds show up without restarting the app.
    const fresh = await fetchJSON(`${ESPN}/${COMP[g.compKey].slug}/summary?event=${g.id}`);
    detailCache[g.id] = fresh;
    if (currentDetailId !== requestedId) return;
    box.innerHTML = buildDetailSections(fresh, g);
  } catch (e) {
    if (currentDetailId !== requestedId) return;
    if (detailCache[g.id]) {
      box.innerHTML = buildDetailSections(detailCache[g.id], g);
    } else {
      box.innerHTML = `<p class="status">Extra details aren't available for this game yet.</p>`;
    }
  }
}

function buildDetailSections(s, g) {
  const out = [];

  // Game info: venue address, TV, officials
  const info = [];
  const venue = s.gameInfo && s.gameInfo.venue;
  if (venue) {
    const addr = venue.address || {};
    const place = [addr.city, addr.state, addr.country].filter(Boolean).join(", ");
    info.push(`<div class="kv"><span>Venue</span><b>${venue.fullName}${place ? " · " + place : ""}</b></div>`);
  }
  const tvs = [...new Set((s.broadcasts || []).map((b) => (b.media && (b.media.shortName || b.media.name)) || "").filter(Boolean))];
  if (tvs.length) info.push(`<div class="kv"><span>Watch</span><b>${tvs.join(", ")}</b></div>`);
  const officials = (s.gameInfo && s.gameInfo.officials) || [];
  if (officials.length) info.push(`<div class="kv"><span>Officials</span><b>${officials.map((o) => o.displayName).join(", ")}</b></div>`);
  if (info.length) out.push(detailSection("Game info", info.join("")));

  // Injuries (mainly NBA; shown whenever ESPN reports them)
  const injTeams = (s.injuries || []).filter((t) => (t.injuries || []).length);
  if (injTeams.length) {
    const html = injTeams.map((t) => `
      <div class="inj-team">
        <div class="inj-team-name">${t.team.displayName}</div>
        ${t.injuries.map((i) => `<div class="inj-row"><span class="inj-player">${i.athlete ? i.athlete.displayName : ""}</span><span class="inj-status">${i.status || ""}</span></div>${(i.details && (i.details.type || i.details.description)) ? `<div class="inj-note">${i.details.type || ""}${i.details.description ? " — " + i.details.description : ""}</div>` : ""}${i.shortComment ? `<div class="inj-note">${i.shortComment}</div>` : ""}`).join("")}
      </div>`).join("");
    out.push(detailSection("Injuries", html));
  }

  // Lineups (soccer; starters appear close to kickoff)
  if (g.sport === "soccer") {
    const rosters = s.rosters || [];
    const withStarters = rosters.map((r) => ({ r, starters: (r.roster || []).filter((p) => p.starter) }));
    if (withStarters.length === 2 && withStarters.every((x) => x.starters.length >= 7)) {
      const html = withStarters.map(({ r, starters }) => `
        <div class="lineup-team">
          <div class="lineup-head"><b>${r.team.displayName}</b>${r.formation ? `<span class="formation">${r.formation}</span>` : ""}</div>
          ${starters.map((p) => `<div class="lineup-row"><span class="jersey">${p.jersey || ""}</span><span class="lineup-name">${p.athlete ? p.athlete.displayName : ""}</span><span class="pos">${p.position ? p.position.abbreviation || "" : ""}</span></div>`).join("")}
        </div>`).join("");
      out.push(detailSection("Lineups", `<div class="lineups">${html}</div>`));
    } else {
      out.push(detailSection("Lineups", `<p class="muted-note">Starting lineups are usually announced about an hour before kickoff.</p>`));
    }
  }

  // Recent form (soccer last five)
  const form = s.lastFiveGames || [];
  if (form.length) {
    const html = form.map((t) => `
      <div class="form-team">
        <div class="inj-team-name">${t.team.displayName}</div>
        ${(t.events || []).map((e) => {
          const res = (e.gameResult || "").toUpperCase();
          const opp = (e.opponent && e.opponent.displayName) || "";
          return `<div class="form-row"><span class="res res-${res}">${res || "•"}</span><span class="form-score">${e.score || ""}</span><span class="form-opp">${e.atVs || ""} ${opp}</span><span class="form-date">${dayFmt.format(new Date(e.gameDate))}</span></div>`;
        }).join("")}
      </div>`).join("");
    out.push(detailSection("Recent form", html));
  }

  // Team leaders (season)
  const leaders = (s.leaders || []).filter((t) => (t.leaders || []).length);
  if (leaders.length) {
    const html = leaders.map((t) => `
      <div class="inj-team">
        <div class="inj-team-name">${t.team.displayName}</div>
        ${t.leaders.map((cat) => {
          const top = (cat.leaders || [])[0] || {};
          return `<div class="inj-row"><span class="inj-player">${cat.displayName || cat.name || ""}</span><span class="leader-val">${top.athlete ? top.athlete.displayName : ""} · ${top.displayValue || ""}</span></div>`;
        }).join("")}
      </div>`).join("");
    out.push(detailSection("Team leaders", html));
  }

  // Odds (when posted)
  const pc = (s.pickcenter || []).find((p) => p && p.details);
  if (pc) {
    const provider = pc.provider ? pc.provider.name : "Odds";
    out.push(detailSection("Odds", `<div class="kv"><span>${provider}</span><b>${pc.details}${pc.overUnder ? " · O/U " + pc.overUnder : ""}</b></div>`));
  }

  return out.length ? out.join("") : `<p class="status">Extra details aren't available for this game yet.</p>`;
}

const dropdown = document.getElementById("filterDropdown");
const filterButton = document.getElementById("filterButton");
const filterMenu = document.getElementById("filterMenu");
const filterLabel = document.getElementById("filterLabel");

function closeMenu() {
  filterMenu.hidden = true;
  dropdown.classList.remove("open");
  filterButton.setAttribute("aria-expanded", "false");
}
filterButton.addEventListener("click", (ev) => {
  ev.stopPropagation();
  const willOpen = filterMenu.hidden;
  if (willOpen) {
    filterMenu.hidden = false;
    dropdown.classList.add("open");
    filterButton.setAttribute("aria-expanded", "true");
  } else {
    closeMenu();
  }
});
document.addEventListener("click", (ev) => {
  if (!dropdown.contains(ev.target)) closeMenu();
});
filterMenu.addEventListener("click", (ev) => {
  const item = ev.target.closest("li[data-filter]");
  if (!item) return;
  state.filter = item.dataset.filter;
  filterLabel.textContent = item.dataset.label;
  const logo = item.querySelector(".menu-logo");
  const pillLogo = document.getElementById("filterLogo");
  if (logo && pillLogo) pillLogo.src = logo.getAttribute("src");
  filterButton.className = "filter-pill kind-" + item.dataset.kind;
  filterMenu.querySelectorAll("li").forEach((li) => li.classList.toggle("is-selected", li === item));
  closeMenu();
  render();
});

async function refresh() {
  try {
    const data = await loadAll();
    state.games = data.games;
    state.updatedAt = data.updatedAt;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) {}
    render();
  } catch (err) {
    const el = document.getElementById("timeline");
    if (!state.games.length) el.innerHTML = '<p class="status error">Could not load schedules. Check your connection and tap refresh.</p>';
  }
}

document.getElementById("refreshBtn").addEventListener("click", async () => {
  // Check for a new app version as well as new schedule data.
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.update();
  } catch (e) {}
  refresh();
});

try {
  const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
  if (cached && cached.games) { state.games = cached.games; state.updatedAt = cached.updatedAt; render(); }
} catch (e) {}
refresh();

if ("serviceWorker" in navigator) {
  // When a new service worker takes over, reload once so the new UI shows.
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
