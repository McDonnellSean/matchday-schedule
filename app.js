"use strict";

const ESPN = "https://site.api.espn.com/apis/site/v2/sports";
const CACHE_KEY = "matchday-cache-v1";
const TEAM_LIMIT = 10;
const UCL_LIMIT = 12;

const LEAGUES = {
  "eng.1": "Premier League",
  "esp.1": "La Liga",
  "uefa.champions": "Champions League",
};

function futureOnly(events) {
  const cutoff = Date.now() - 4 * 60 * 60 * 1000; // keep games that just started
  return events
    .filter((e) => e.date && new Date(e.date).getTime() >= cutoff)
    .sort((a, b) => new Date(a.date) - new Date(b.date));
}

function toGame(e, compLabel) {
  const comp = (e.competitions && e.competitions[0]) || {};
  const venue = comp.venue && comp.venue.fullName ? comp.venue.fullName : "";
  const competitors = comp.competitors || [];
  const names = competitors.map((c) => (c.team && c.team.displayName) || "");
  return {
    id: e.id,
    date: e.date,
    title: e.name || names.filter(Boolean).join(" vs "),
    comp: compLabel,
    venue,
    teams: names,
  };
}

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

async function loadLakers() {
  const data = await fetchJSON(`${ESPN}/basketball/nba/teams/13/schedule`);
  return futureOnly(data.events || []).slice(0, TEAM_LIMIT).map((e) => toGame(e, "NBA"));
}

async function loadSoccerLeague(slug) {
  const year = new Date().getFullYear();
  const years = [year, year + 1];
  const byId = new Map();
  await Promise.all(
    years.map(async (y) => {
      try {
        const data = await fetchJSON(`${ESPN}/soccer/${slug}/scoreboard?dates=${y}&limit=1000`);
        (data.events || []).forEach((e) => byId.set(e.id, e));
      } catch (err) {
        /* one year failing should not kill the league */
      }
    })
  );
  return [...byId.values()];
}

function teamGames(events, teamName, compBySlug) {
  return futureOnly(
    events.filter((e) => {
      const comp = (e.competitions && e.competitions[0]) || {};
      const names = (comp.competitors || []).map((c) => (c.team && c.team.displayName) || "");
      return names.includes(teamName);
    })
  )
    .slice(0, TEAM_LIMIT)
    .map((e) => toGame(e, compBySlug(e)));
}

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function relLabel(dateStr) {
  const d = new Date(dateStr);
  const now = new Date();
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(d) - startOf(now)) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Tomorrow";
  return "In " + days + " days";
}

function gameCard(g, hero) {
  const d = new Date(g.date);
  const fav = /Arsenal|Real Madrid|Lakers/.test(g.title);
  return `<article class="game-card${hero ? " hero" : ""}">
    <div class="comp">${g.comp}${hero ? "" : `<span class="badge${fav ? " fav" : ""}">${relLabel(g.date)}</span>`}</div>
    <div class="teams">${g.title}</div>
    <div class="meta"><span class="when">${relLabel(g.date)} · ${dayFmt.format(d)} · ${timeFmt.format(d)}</span>${g.venue ? `<br>${g.venue}` : ""}</div>
  </article>`;
}

function renderList(id, games, emptyMsg) {
  const el = document.getElementById(id);
  if (!games || games.length === 0) {
    el.innerHTML = `<p class="status">${emptyMsg}</p>`;
    return;
  }
  el.innerHTML = games.map((g) => gameCard(g, false)).join("");
}

function renderAll(data) {
  const all = [...(data.lakers || []), ...(data.arsenal || []), ...(data.realmadrid || [])]
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  if (all.length) {
    document.getElementById("nextUp").hidden = false;
    document.getElementById("nextUpCard").innerHTML = gameCard(all[0], true);
  }
  renderList("list-lakers", data.lakers, "No upcoming Lakers games found.");
  renderList("list-arsenal", data.arsenal, "No upcoming Arsenal games found.");
  renderList("list-realmadrid", data.realmadrid, "No upcoming Real Madrid games found.");
  renderList("list-ucl", data.ucl, "No upcoming Champions League matches found.");
  if (data.updatedAt) {
    document.getElementById("updatedAt").textContent =
      "Updated " + new Date(data.updatedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " · Schedules from ESPN";
  }
}

async function loadAll() {
  const [lakers, eng, esp, uclEvents] = await Promise.all([
    loadLakers().catch(() => null),
    loadSoccerLeague("eng.1").catch(() => []),
    loadSoccerLeague("esp.1").catch(() => []),
    loadSoccerLeague("uefa.champions").catch(() => []),
  ]);

  const compFor = (pool) => (e) => pool.get(e.id) || "League";
  const engComp = new Map(eng.map((e) => [e.id, LEAGUES["eng.1"]]));
  const espComp = new Map(esp.map((e) => [e.id, LEAGUES["esp.1"]]));
  const uclComp = new Map(uclEvents.map((e) => [e.id, LEAGUES["uefa.champions"]]));
  const compOf = (e) => uclComp.get(e.id) || engComp.get(e.id) || espComp.get(e.id) || "League";

  const arsenalPool = [...eng, ...uclEvents.filter((e) => !engComp.has(e.id))];
  const realPool = [...esp, ...uclEvents.filter((e) => !espComp.has(e.id))];

  const data = {
    lakers: lakers || [],
    arsenal: teamGames(arsenalPool, "Arsenal", compOf),
    realmadrid: teamGames(realPool, "Real Madrid", compOf),
    ucl: futureOnly(uclEvents).slice(0, UCL_LIMIT).map((e) => toGame(e, LEAGUES["uefa.champions"])),
    updatedAt: Date.now(),
  };
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) {}
  return data;
}

async function refresh() {
  try {
    const data = await loadAll();
    renderAll(data);
  } catch (err) {
    document.querySelectorAll(".game-list").forEach((el) => {
      if (el.querySelector(".status")) el.innerHTML = '<p class="status error">Could not load schedules. Check your connection and tap Refresh.</p>';
    });
  }
}

document.getElementById("refreshBtn").addEventListener("click", refresh);

// Show cached schedules instantly, then refresh live.
try {
  const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
  if (cached) renderAll(cached);
} catch (e) {}
refresh();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
