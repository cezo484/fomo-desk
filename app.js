/* app.js — Grok Bot iPhone app (STEP 4 skeleton).
   Data comes only from /api/state (and /api/activity in STEP 8).
   States: loading = skeleton blocks; empty = "Waiting for the first trade" /
   "Nothing yet tonight"; error = red row under the navbar, keep last good
   numbers, never a blank screen, never a made-up number.
   Tab bar: 4 visual tabs (Home / Bots / Activity / Account), tappable,
   switch screens. Activity tab renders trades as visual cards (bought / sold /
   stopped / rejected) plus open positions as cards. */

const BOT_COLORS = {
  scanner: "#64d2ff", analyst: "#ffd60a", brain: "#bf5af2",
  executor: "#00d35a", risk: "#ff6b9a",
};
const BOT_LABELS = {
  scanner: "Scanner", analyst: "Analyst", brain: "Brain",
  executor: "Executor", risk: "Risk",
};

let lastGood = null;
let retryTimer = 5;
let range = "LIVE";

function $(id) { return document.getElementById(id); }
function money(n) {
  return "$" + Number(n || 0).toLocaleString("en-US",
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstChild;
}

/* ---- tab bar: visual + tappable (user requirement) ---- */
document.querySelectorAll("#tabbar .tab").forEach(btn => {
  btn.addEventListener("click", () => showScreen(btn.dataset.screen));
});
$("avatarBtn").addEventListener("click", () => showScreen("account"));
$("seeAllBtn").addEventListener("click", () => showScreen("activity"));

function showScreen(name) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  $("screen-" + name).classList.add("active");
  document.querySelectorAll("#tabbar .tab").forEach(t =>
    t.classList.toggle("active", t.dataset.screen === name));
  window.scrollTo(0, 0);
}

/* ---- range switch ---- */
document.querySelectorAll(".range-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".range-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    range = btn.dataset.range;
    fetchState();
  });
});

/* ---- renderers ---- */
function renderState(s) {
  lastGood = s;
  $("errorRow").classList.add("hidden");

  $("balance").textContent = money(s.balance);
  $("cashLabel").textContent = money(s.balance);
  $("liveCashLabel").textContent = money(s.live_cash_verified_usd);
  $("todayPct").textContent = (s.today_pct >= 0 ? "+" : "") + (s.today_pct || 0).toFixed(2) + "%";
  $("todayPct").style.color = (s.today_pct || 0) >= 0 ? "#00d35a" : "#ff453a";
  $("multiplier").textContent = (s.multiplier || 1).toFixed(2) + "×";
  $("modeLabel").textContent = s.mode;
  $("paperBadge").style.display = s.mode === "PAPER" ? "" : "none";

  const running = (s.bots || []).filter(b => b.status === "running").length;
  $("botsRunning").textContent = running;

  // bot carousel (Home) + full cards (Bots tab)
  const carousel = $("botCarousel");
  carousel.innerHTML = "";
  const full = $("botFullList");
  full.innerHTML = "";
  (s.bots || []).forEach(b => {
    const color = BOT_COLORS[b.name] || "#fff";
    carousel.appendChild(el(
      `<div class="bot-mini"><div class="bot-name" style="color:${color}">${BOT_LABELS[b.name] || b.name}</div>
       <div class="bot-count">${b.count || 0} ${b.name === "scanner" ? "pools" : b.name === "analyst" ? "taken apart" : b.name === "brain" ? "sized" : b.name === "executor" ? "trades" : "guarding"}</div>
       <div class="bot-status">${b.status}</div></div>`));
    full.appendChild(el(
      `<div class="bot-full"><div class="bot-head">
         <span class="status-dot ${b.status === "running" ? "running" : ""}"></span>
         <b style="color:${color}">${BOT_LABELS[b.name] || b.name}</b>
         <span class="spacer"></span><span>${b.status}</span></div>
       <div class="bot-meta">Today's count: ${b.count || 0}</div>
       <div class="decisions">Last decisions: none yet (STEP 6)</div></div>`));
  });

  renderPositions(s.positions || []);
  renderActivity(s.activity_rows || [], "preview");
  renderActivity(s.activity_rows || [], "full");
  renderTradesBox(s);
  drawChart($("chart"), (s.chart_points || []), (s.chart_marks || []));

  $("lastUpdate").textContent = s.updated_at || "—";
}

/* Positions as visual cards (Activity tab, top section). */
function renderPositions(positions) {
  const box = $("positionsList");
  box.innerHTML = "";
  if (!positions.length) {
    box.appendChild(el(`<div class="empty-state">No open positions</div>`));
    return;
  }
  positions.forEach(p => {
    box.appendChild(el(
      `<div class="trade-card"><div class="trade-main">
         <div class="trade-title">${p.symbol || p.mint}</div>
         <div class="trade-sub">in ${money(p.size_usd)} · entry ${money(p.entry_price)}</div>
         <span class="pill open">OPEN</span></div>
       <div class="trade-right"><div class="trade-value">${money(p.pnl_usd)}</div>
         <div class="trade-pct">${p.pnl_pct || 0}%</div></div></div>`));
  });
}

/* Trades as visual cards: bought / sold / stopped / rejected, with status pill. */
function renderActivity(rows, where) {
  const box = where === "preview" ? $("activityPreview") : $("activityFull");
  box.innerHTML = "";
  const list = where === "preview" ? rows.slice(0, 5) : rows;
  if (!list.length) {
    box.appendChild(el(
      `<div class="empty-state">${where === "preview" ? "Waiting for the first trade" : "Nothing yet tonight"}</div>`));
    return;
  }
  list.forEach(r => {
    const kind = (r.kind || "rejected").toLowerCase();
    const pillClass = kind === "bought" ? "bought" : kind === "sold" ? "sold"
      : kind === "stopped" ? "stopped" : "rejected";
    const verified = r.verified === true
      ? `<span class="pill verified">verified</span>`
      : r.verified === false ? `<span class="pill unverified">unverified</span>` : "";
    box.appendChild(el(
      `<button class="trade-card"><div class="trade-main">
         <div class="trade-title">${r.title || r.mint}</div>
         <div class="trade-sub">${r.subtitle || ""}</div>
         <span class="pill ${pillClass}">${kind.toUpperCase()}</span> ${verified}</div>
       <div class="trade-right"><div class="trade-value">${r.value || ""}</div>
         <div class="trade-pct">${r.time || ""}</div></div></button>`));
  });
}

/* Trades box (Activity tab, top): one prominent box for open positions
   + recent trades. Empty state is honest Turkish text — never a fake
   trade. Updates live on every state poll. */
function renderTradesBox(s) {
  const hasPositions = (s.positions || []).length > 0;
  const hasTrades = (s.activity_rows || []).length > 0;
  const hasAny = hasPositions || hasTrades;
  $("tradesEmpty").classList.toggle("hidden", hasAny);
  $("tradesContent").classList.toggle("hidden", !hasAny);
  const n = (s.positions || []).length + (s.activity_rows || []).length;
  $("tradesCount").textContent = n + " işlem";
}

function renderSettings() {
  // STEP 12 values, read-only until /api/settings lands (STEP 8).
  const rows = [
    ["scanner.min_liquidity_usd", "$20,000"],
    ["analyst.min_score", "70"],
    ["brain.risk_per_trade_pct", "3% PAPER · 10.7% LIVE *"],
    ["brain.max_ticket_usd", "$50"],
    ["executor.dip_pct", "15%"],
    ["risk.stop_pct", "25%"],
    ["desk.mode", "PAPER"],
    ["desk.fomo_handle", "@cezo484"],
  ];
  const box = $("settingsList");
  box.innerHTML = "";
  rows.forEach(([k, v]) => {
    box.appendChild(el(`<div class="row"><span>${k}</span><span class="value">${v}</span></div>`));
  });
  box.appendChild(el(`<p class="hint">* user-approved override 2026-12-07 ($5 budget).</p>`));
}

/* ---- polling ----
   Plan B (GitHub Pages): opened as {URL}#d={DATA_PATH} -> poll the
   published files d/<DATA_PATH>/state.json (fragment never leaves the
   browser). No fragment -> local process /api/state (Plan A / local dev).
   The DATA_PATH value is never written into any file; it comes from the
   URL the owner opens.
   STEP 8: /api/* needs APP_TOKEN (else 401). The token arrives once as
   {URL}#t={APP_TOKEN}, is kept in localStorage, and is sent as an
   Authorization: Bearer header on every /api/* fetch. It is never
   logged and never put in a URL query. */
const DATA_PATH = (location.hash.match(/d=([0-9a-f]{64})/) || [])[1] || null;
const _fragToken = (location.hash.match(/t=([0-9a-f]{64})/) || [])[1] || null;
if (_fragToken) localStorage.setItem("desk_app_token", _fragToken);
const APP_TOKEN = localStorage.getItem("desk_app_token") || null;
// Deep link to a tab: {URL}#screen=activity (also works with #d= / #t=).
const _fragScreen = (location.hash.match(/screen=(home|bots|activity|account)/) || [])[1] || null;
if (_fragScreen) showScreen(_fragScreen);
const apiHeaders = APP_TOKEN
  ? { Authorization: "Bearer " + APP_TOKEN } : {};

async function fetchState() {
  try {
    const url = DATA_PATH ? `d/${DATA_PATH}/state.json` : "/api/state";
    const res = await fetch(url, {
      cache: "no-store",
      headers: DATA_PATH ? {} : apiHeaders,
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const s = await res.json();
    // normalize skeleton shape for the renderers
    s.chart_points = s.chart_points || [];
    s.chart_marks = s.chart_marks || [];
    s.activity_rows = s.activity_rows || [];
    renderState(s);
  } catch (e) {
    const row = $("errorRow");
    row.classList.remove("hidden");
    $("retryN").textContent = retryTimer;
    $("lastUpdate").textContent = lastGood ? (lastGood.updated_at || "—") : "never";
    // keep last good numbers on screen; retry in 5s
  }
}

renderSettings();
fetchState();
setInterval(fetchState, 5000);
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
