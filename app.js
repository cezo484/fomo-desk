/* app.js — Grok Bot iPhone app (STEP 10).
   Data comes only from /api/state (Plan A) or the Plan B poll files
   (d/{DATA_PATH}/state.json, chart-{range}.json). Every FOMO URL the app
   shows arrives in that state, built server-side by links.py (STEP 7) —
   this file builds no FOMO URL and contains none.
   States: loading = skeleton blocks; empty = "Waiting for the first
   trade" / "Nothing yet tonight"; error = red row under the navbar, keep
   last good numbers, never a blank screen, never a made-up number.
   Tab bar: 4 visual tabs (Home / Bots / Activity / Account), tappable,
   switch screens. Activity tab renders trades as visual cards plus the
   "İşlemler" box (open positions + recent trades). */

const BOT_COLORS = {
  scanner: "#64d2ff", analyst: "#ffd60a", brain: "#bf5af2",
  executor: "#00d35a", risk: "#ff6b9a",
};
const BOT_LABELS = {
  scanner: "Scanner", analyst: "Analyst", brain: "Brain",
  executor: "Executor", risk: "Risk",
};
const AUDIT_LAYERS = [
  "Mint authority", "Freeze authority", "Dev wallet", "Top 10",
  "Liquidity", "Pool age", "Bundles", "Delegations",
];
const SETTING_GROUPS = ["scanner", "analyst", "social", "brain",
  "executor", "risk", "desk"];

let lastGood = null;
let retryTimer = 5;
let range = "LIVE";
let currentCoin = null;   /* {mint, symbol, name, fomo_url, position?} */
let sellPct = 100;
const reducedMotion = window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function $(id) { return document.getElementById(id); }
function money(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  return "$" + Number(n).toLocaleString("en-US",
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
/* Small prices (memecoin entries): $0.001 must not round to $0.00. */
function moneySmall(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  if (Number(n) >= 0.01) return money(n);
  return "$" + Number(n).toLocaleString("en-US",
    { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}
function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstChild;
}
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g,
    c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
           "'": "&#39;"}[c]));
}
function shortMint(m) {
  return m ? m.slice(0, 4) + "…" + m.slice(-4) : "—";
}

/* ---- tab bar: visual + tappable (user requirement) ---- */
document.querySelectorAll("#tabbar .tab").forEach(btn => {
  btn.addEventListener("click", () => showScreen(btn.dataset.screen));
});
$("avatarBtn").addEventListener("click", () => showScreen("account"));
$("seeAllBtn").addEventListener("click", () => showScreen("activity"));
document.querySelectorAll(".back-btn").forEach(btn => {
  btn.addEventListener("click", () => showScreen(btn.dataset.back));
});

function showScreen(name) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  const target = $("screen-" + name);
  if (target) target.classList.add("active");
  document.querySelectorAll("#tabbar .tab").forEach(t =>
    t.classList.toggle("active", t.dataset.screen === name));
  window.scrollTo(0, 0);
}

/* ---- search (navbar) ---- */
$("searchBtn").addEventListener("click", () => {
  $("searchOverlay").classList.remove("hidden");
  $("searchInput").focus();
  runSearch("");
});
$("searchClose").addEventListener("click", () => {
  $("searchOverlay").classList.add("hidden");
  $("searchInput").value = "";
});
$("searchInput").addEventListener("input", e => runSearch(e.target.value));

function searchPool() {
  const s = lastGood || {};
  const pool = [];
  (s.positions || []).forEach(p => pool.push({
    kind: "position", mint: p.mint, symbol: p.symbol, name: p.name,
    title: p.symbol, subtitle: "Open position · " + money(p.size_usd) + " in",
    fomo_url: p.fomo_url, position: p,
  }));
  (s.activity_rows || []).forEach(r => pool.push({
    kind: r.kind, mint: r.mint, symbol: null, name: null,
    title: r.title, subtitle: r.subtitle, fomo_url: r.fomo_url, row: r,
  }));
  return pool;
}

function runSearch(q) {
  const box = $("searchResults");
  box.innerHTML = "";
  const query = (q || "").trim().toLowerCase();
  const pool = searchPool();
  if (!pool.length) {
    box.appendChild(el(`<div class="empty-state">Henüz işlem yok — aranacak coin yok.</div>`));
    return;
  }
  const hits = query
    ? pool.filter(p => [p.symbol, p.name, p.title, p.mint]
        .some(v => v && String(v).toLowerCase().includes(query)))
    : pool.slice(0, 10);
  if (!hits.length) {
    box.appendChild(el(`<div class="empty-state">Bu gece işlem görmedi: “${esc(q)}” bulunamadı.</div>`));
    return;
  }
  hits.forEach(h => {
    const btn = el(
      `<button class="trade-card"><div class="trade-main">
         <div class="trade-title">${esc(h.title || shortMint(h.mint))}</div>
         <div class="trade-sub">${esc(h.subtitle || "")}</div></div>
       <div class="trade-right"><div class="trade-value">${esc(h.kind || "")}</div></div></button>`);
    btn.addEventListener("click", () => {
      $("searchOverlay").classList.add("hidden");
      if ((h.kind || "").toLowerCase() === "rejected") openAudit(h);
      else openCoin(h);
    });
    box.appendChild(btn);
  });
}

/* ---- range switch ---- */
document.querySelectorAll(".range-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".range-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    range = btn.dataset.range;
    fetchChart();
  });
});

/* ---- balance odometer: changed digits roll 600ms ease-out, 30ms
   stagger; prefers-reduced-motion: values swap instantly. ---- */
let shownBalance = null;
function renderBalance(value) {
  const node = $("balance");
  if (reducedMotion || shownBalance === null) {
    node.textContent = money(value);
    shownBalance = value;
    return;
  }
  const from = shownBalance, to = value, start = performance.now();
  shownBalance = value;
  function tick(now) {
    const t = Math.min(1, (now - start) / 600);
    const eased = 1 - Math.pow(1 - t, 3);
    node.textContent = money(from + (to - from) * eased);
    if (t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

/* ---- renderers ---- */
function renderState(s) {
  lastGood = s;
  $("errorRow").classList.add("hidden");

  renderBalance(s.balance);
  $("cashLabel").textContent = money(s.balance);
  $("liveCashLabel").textContent = money(s.live_cash_verified_usd);
  $("todayPct").textContent = (s.today_pct >= 0 ? "+" : "") + (s.today_pct || 0).toFixed(2) + "%";
  $("todayPct").style.color = (s.today_pct || 0) >= 0 ? "#00d35a" : "#ff453a";
  $("multiplier").textContent = (s.multiplier || 1).toFixed(2) + "×";
  $("modeLabel").textContent = s.mode;
  $("paperBadge").style.display = s.mode === "PAPER" ? "" : "none";
  $("liveSwitchBtn").style.display = s.mode === "PAPER" ? "" : "none";
  $("modeHint").textContent = s.mode === "LIVE"
    ? "LIVE moddasınız. PAPER'a dönüş Telegram üzerinden yapılır (STEP 11)."
    : "Plan B: mod değişimi Telegram üzerinden yapılır (STEP 11).";

  const running = (s.bots || []).filter(b => b.status === "running").length;
  $("botsRunning").textContent = running;

  renderBotCards(s);
  renderPositions(s.positions || []);
  renderActivity(s.activity_rows || [], "preview");
  renderActivity(s.activity_rows || [], "full");
  renderTradesBox(s);
  renderLastOrder(s.last_order);
  renderLane(s.lane_holder);
  renderSettings(s);
  renderLinks(s.links || {});
  renderBell(s.activity_rows || []);
  drawChart($("chart"), (s.chart_points || []), (s.chart_marks || []));

  $("lastUpdate").textContent = s.updated_at || "—";
}

/* Bot cards (Home carousel + Bots tab), per STEP 10 spec. Details come
   from state: counts, settings (stop/trail/dip pills), decisions.
   No decision yet -> honest "not started / no decisions yet", never a
   made-up score or layer result. */
function botDetail(b, s) {
  const settings = (s.settings || {}) || {};
  const decs = ((s.decisions || {})[b.name]) || [];
  const last = decs[0] || null;
  if (b.status === "killed") {
    return `<div class="bot-killed">killed · ${esc(b.reason || "")}</div>`;
  }
  switch (b.name) {
  case "scanner":
    return `<div class="bot-count">${b.count || 0} pools</div>
      <div class="bot-status">${last ? "passed → Analyst" : "waiting for migrations"}</div>`;
  case "analyst": {
    const score = last && last.payload && last.payload.score;
    const ring = score === undefined || score === null
      ? `<span class="score-ring none">—</span>`
      : `<span class="score-ring ${score >= 70 ? "pass" : "fail"}">${score}</span>`;
    const strips = AUDIT_LAYERS.map((name, i) => {
      const layer = last && last.payload && last.payload.layers &&
        last.payload.layers[i];
      const cls = !layer ? "grey" : layer.pass ? "green" : "red";
      return `<span class="layer-strip ${cls}" title="${esc(name)}"></span>`;
    }).join("");
    return `<div class="bot-count">${b.count || 0} taken apart</div>
      <div class="analyst-line">${ring}<span class="layer-strips">${strips}</span></div>
      <div class="bot-status">${last ? "Social " + (last.payload && last.payload.socialPts !== undefined ? "+" + last.payload.socialPts : "off") : "no audit yet"}</div>`;
  }
  case "brain": {
    const risk = (settings.brain || {}).risk_per_trade_pct;
    const size = last && last.payload && last.payload.sizeUsd;
    return `<div class="bot-count">Sizing</div>
      <div class="bot-status">${size !== undefined && size !== null
        ? money(size) + " · " + (last.payload.pctOfCash || "") + "% of cash"
        : (risk ? "risk " + risk + "% · full size ≥ " + (settings.brain.full_size_score || 80) : "no coin sized yet")}</div>`;
  }
  case "executor": {
    const dip = (settings.executor || {}).dip_pct;
    const busy = (s.lane_holder || "").indexOf("Executor") === 0;
    return `<div class="bot-count">${b.count || 0} trades</div>
      <div class="bot-status">${busy ? "Clicking Buy..." : (dip ? "Waiting for a dip -" + dip + "%" : "waiting")}</div>`;
  }
  case "risk": {
    const stop = (settings.risk || {}).stop_pct;
    const trail = (settings.executor || {}).trail_pct;
    return `<div class="bot-count">Guarding</div>
      <div class="bot-pills"><span class="pill stopped">stop -${stop || 25}%</span>
        <span class="pill sold">trail ${trail || 40}%</span></div>`;
  }
  default:
    return `<div class="bot-count">${b.count || 0}</div>`;
  }
}

function renderBotCards(s) {
  const carousel = $("botCarousel");
  carousel.innerHTML = "";
  const full = $("botFullList");
  full.innerHTML = "";
  (s.bots || []).forEach(b => {
    const color = BOT_COLORS[b.name] || "#fff";
    const label = BOT_LABELS[b.name] || b.name;
    const detail = botDetail(b, s);
    const killed = b.status === "killed";
    carousel.appendChild(el(
      `<div class="bot-mini${killed ? " killed" : ""}">
         <div class="bot-name" style="color:${color}">${label}</div>
         ${detail}</div>`));
    const decs = ((s.decisions || {})[b.name]) || [];
    const decHtml = decs.length
      ? decs.slice(0, 20).map(d => {
        const sym = d.payload && d.payload.symbol;
        const title = sym || shortMint(d.mint);
        const verdict = d.verdict === "yes" ? "✓" : "✗";
        return `<div class="decision-row"><span style="color:${color}">${verdict}</span>
          <span class="decision-mint">${esc(title)}</span>
          <span class="decision-reason">${esc(d.reason || "")}</span>
          <span class="decision-time">${(d.ts || "").slice(11, 16)}</span></div>`;
      }).join("")
      : `<div class="decisions">No decisions yet</div>`;
    const riskLocked = b.name === "risk" && (s.positions || []).length > 0;
    const paused = b.status === "paused";
    full.appendChild(el(
      `<div class="bot-full${killed ? " killed" : ""}">
         <div class="bot-head">
           <span class="status-dot ${b.status === "running" ? "running" : ""}"></span>
           <b style="color:${color}">${label}</b>
           <span class="spacer"></span><span>${b.status}</span></div>
         <div class="bot-meta">Today's count: ${b.count || 0}</div>
         ${detail}
         <div class="bot-actions">
           <label class="switch-row"><span>Pause</span>
             <input type="checkbox" class="pause-switch" data-bot="${b.name}"
               ${paused ? "checked" : ""} ${riskLocked || PLAN_B ? "disabled" : ""}>
             <span class="switch-ui"></span></label>
           ${riskLocked ? `<span class="hint">Risk locked while a position is open</span>` : ""}
           <button class="link-btn bot-settings-btn" data-bot="${b.name}">Settings</button>
         </div>
         <div class="bot-decisions">${decHtml}</div></div>`));
  });
  full.querySelectorAll(".pause-switch").forEach(sw => {
    sw.addEventListener("change", () => pauseBot(sw.dataset.bot, sw.checked, sw));
  });
  full.querySelectorAll(".bot-settings-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      showScreen("account");
      const group = $("settings-" + btn.dataset.bot);
      if (group) group.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
    });
  });
}

/* Pause: Plan A tries POST /api/bots/{name}/pause|resume (STEP 11 API);
   Plan B has no such path — pause goes through Telegram. A failed call
   reverts the switch and says so; nothing is faked as paused. */
async function pauseBot(name, pause, sw) {
  if (PLAN_B) {
    sw.checked = !pause;
    alert("Plan B: bot duraklatma Telegram üzerinden yapılır (STEP 11).");
    return;
  }
  const action = pause ? "pause" : "resume";
  try {
    const res = await fetch(`/api/bots/${name}/${action}`, {
      method: "POST", headers: apiHeaders,
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
  } catch (e) {
    sw.checked = !pause;
    alert("Duraklatma API'si henüz açık değil (STEP 11) — değişiklik kaydedilmedi.");
  }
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
    const pnl = p.pnl_usd === null || p.pnl_usd === undefined ? "—" : money(p.pnl_usd);
    const pct = p.pnl_pct === null || p.pnl_pct === undefined ? "" : (p.pnl_pct >= 0 ? "+" : "") + p.pnl_pct + "%";
    const card = el(
      `<button class="trade-card"><div class="trade-main">
         <div class="trade-title">${esc(p.symbol || shortMint(p.mint))}</div>
         <div class="trade-sub">in ${money(p.size_usd)} · entry ${money(p.entry_price)}</div>
         <span class="pill open">OPEN</span></div>
       <div class="trade-right"><div class="trade-value">${pnl}</div>
         <div class="trade-pct">${pct}</div></div></button>`);
    card.addEventListener("click", () => openCoin({
      kind: "position", mint: p.mint, symbol: p.symbol, name: p.name,
      title: p.symbol, fomo_url: p.fomo_url, position: p,
    }));
    box.appendChild(card);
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
    const card = el(
      `<button class="trade-card"><div class="trade-main">
         <div class="trade-title">${esc(r.title || shortMint(r.mint))}</div>
         <div class="trade-sub">${esc(r.subtitle || "")}</div>
         <span class="pill ${pillClass}">${kind.toUpperCase()}</span> ${verified}</div>
       <div class="trade-right"><div class="trade-value">${esc(r.value || "")}</div>
         <div class="trade-pct">${esc(r.time || "")}</div></div></button>`);
    card.addEventListener("click", () => {
      if (kind === "rejected") openAudit(r);
      else openCoin(r);
    });
    box.appendChild(card);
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

/* Last order under the Live screen card, with its 3 checks. */
function renderLastOrder(last) {
  const node = $("lastOrder");
  if (!last) {
    node.textContent = "No order yet tonight";
    return;
  }
  const verb = last.side === "sell" ? "Sold" : "Bought";
  const c = last.checks || {};
  const check = k => c[k] === true ? "✓" : c[k] === false ? "✗" : "–";
  const status = c.screen === true && c.api === true && c.chain !== false
    ? "verified" : last.status || "";
  node.innerHTML = `${verb} ${esc(shortMint(last.mint))} · ${money(last.usd)} · ${esc(status)} ` +
    `<span class="checks">screen ${check("screen")} · api ${check("api")} · chain ${check("chain")}</span>`;
}

function renderLane(holder) {
  $("laneHolder").textContent = holder || "Idle";
}

/* ---- Live screen (STEP 9 frame) ----
   Plan A: /api/screen.jpg every 1s. Plan B: the published screen.jpg
   every 15s. Double buffered: a preloader Image swaps the visible one
   only after load, so it never flashes. Frame age comes from the state's
   screen_updated_at; under 5s = red "Live · Bot's computer", older =
   grey "Last frame {time}". No frame yet -> honest placeholder. */
const frameImg = document.createElement("img");
frameImg.alt = "Bot's screen";
frameImg.className = "live-frame-img";
let frameShown = false;
let frameAgeTimer = null;

function screenUrl() {
  const bust = "t=" + Date.now();
  return DATA_PATH ? `d/${DATA_PATH}/screen.jpg?${bust}` : `/api/screen.jpg?${bust}`;
}

function pollScreen() {
  const pre = new Image();
  pre.onload = () => {
    const box = $("liveFrame");
    if (!frameShown) {
      box.innerHTML = "";
      box.appendChild(frameImg);
      frameShown = true;
    }
    frameImg.src = pre.src;
    updateFrameAge();
  };
  pre.onerror = () => { /* no frame yet — keep the placeholder */ };
  pre.src = screenUrl();
}

function updateFrameAge() {
  const s = lastGood || {};
  const label = $("liveLabel"), dot = $("liveDot");
  if (!s.screen_updated_at) {
    dot.className = "live-dot grey";
    label.textContent = frameShown ? "Last frame —" : "No frame yet";
    return;
  }
  const age = (Date.now() - Date.parse(s.screen_updated_at)) / 1000;
  const time = s.screen_updated_at.slice(11, 16);
  if (age < 5) {
    dot.className = "live-dot red";
    label.textContent = "Live · Bot's computer";
  } else {
    dot.className = "live-dot grey";
    label.textContent = "Last frame " + time;
  }
}

/* ---- Coin / Audit screens ---- */
function openCoin(item) {
  currentCoin = item;
  const p = item.position || null;
  $("coinName").textContent = item.symbol || item.title || shortMint(item.mint);
  $("coinMeta").textContent = (item.symbol || shortMint(item.mint)) +
    " · Solana" + (p ? " · open" : "");
  $("coinShield").classList.toggle("hidden", !p);
  /* Big price = latest known price; no price feed yet -> dash, never
     the entry price dressed up as the current one. */
  $("coinPrice").textContent = p && p.price !== null && p.price !== undefined
    ? moneySmall(p.price) : "—";
  const change = p && p.pnl_pct !== null && p.pnl_pct !== undefined
    ? ((p.pnl_pct >= 0 ? "▲ " : "▼ ") + Math.abs(p.pnl_pct) + "% since entry")
    : "No price yet — first trade fills this in";
  $("coinChange").textContent = change;
  $("coinChange").style.color = p && p.pnl_pct >= 0 ? "#00d35a"
    : p && p.pnl_pct < 0 ? "#ff453a" : "rgba(235,235,245,0.6)";
  $("coinMcap").textContent = "—";
  $("coinLiq").textContent = "—";
  $("coinHolders").textContent = "—";
  $("coinPosition").textContent = p
    ? money(p.size_usd) + " in · entry " + moneySmall(p.entry_price) + " · Executor"
    : "No open position";
  const fomo = $("coinFomoBtn");
  if (item.fomo_url) {
    fomo.href = item.fomo_url;
    fomo.classList.remove("hidden");
  } else {
    fomo.classList.add("hidden");
  }
  $("coinSellBtn").classList.toggle("hidden", !p);
  $("coinNote").textContent = p
    ? "" : "Bu coin bu gece işlem görmedi; fiyat ve istatistikler ilk işlemle dolar.";
  drawChart($("coinChart"), [], []);
  showScreen("coin");
}

function openAudit(item) {
  $("auditName").textContent = item.title || shortMint(item.mint);
  $("auditMeta").textContent = "8 katman, sırayla okunur. Kırmızı katmanda durulur, gerisi gri kalır.";
  const layers = AUDIT_LAYERS.map((name, i) => el(
    `<div class="audit-layer"><span class="audit-disc grey">${i + 1}</span>
       <span class="audit-name">${esc(name)}</span>
       <span class="audit-value">not checked</span></div>`));
  const box = $("auditLayers");
  box.innerHTML = "";
  layers.forEach(l => box.appendChild(l));
  $("auditSocial").textContent = "Social: off";
  const fomo = $("auditFomoBtn");
  if (item.fomo_url) {
    fomo.href = item.fomo_url;
    fomo.classList.remove("hidden");
  } else {
    fomo.classList.add("hidden");
  }
  showScreen("audit");
}

/* ---- Sell sheet ---- */
$("coinSellBtn").addEventListener("click", () => {
  if (!currentCoin || !currentCoin.position) return;
  $("sellTitle").textContent = "Sell " + (currentCoin.symbol || shortMint(currentCoin.mint));
  $("sellMsg").textContent = "";
  $("sellSheet").classList.remove("hidden");
});
$("sellCancel").addEventListener("click", () => $("sellSheet").classList.add("hidden"));
document.querySelectorAll(".pct-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".pct-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    sellPct = Number(btn.dataset.pct);
  });
});
$("sellConfirm").addEventListener("click", async () => {
  const msg = $("sellMsg");
  if (!currentCoin || !currentCoin.position) return;
  if (PLAN_B) {
    msg.textContent = "Plan B: satış Telegram üzerinden yapılır (STEP 11).";
    return;
  }
  msg.textContent = "Sending…";
  try {
    const res = await fetch(`/api/sell/${currentCoin.mint}`, {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, apiHeaders),
      body: JSON.stringify({ pct: sellPct, confirm: true }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    msg.textContent = "Sell queued — Executor clicks it, verified.";
    $("sellSheet").classList.add("hidden");
    fetchState();
  } catch (e) {
    msg.textContent = "Satış API'si henüz açık değil (STEP 11) — satış kaydedilmedi.";
  }
});

/* ---- Account: links, mode switch, settings ---- */
function renderLinks(links) {
  const profile = $("profileBtn");
  if (links.profile_url) {
    profile.href = links.profile_url;
    profile.classList.remove("disabled-link");
  }
  $("inviteBtn").onclick = async () => {
    const url = links.signup_url;
    const msg = $("inviteMsg");
    if (!url) { msg.textContent = "Bağlantı henüz yok."; return; }
    if (navigator.share) {
      try { await navigator.share({ url }); msg.textContent = ""; return; }
      catch (e) { /* user cancelled — fall through to copy */ }
    }
    try {
      await navigator.clipboard.writeText(url);
      msg.textContent = "Link copied";
    } catch (e) {
      msg.textContent = url;
    }
  };
}

$("liveSwitchBtn").addEventListener("click", () => {
  $("liveConfirm").classList.remove("hidden");
  $("liveTypeInput").focus();
});
$("liveConfirmBtn").addEventListener("click", async () => {
  const msg = $("liveMsg");
  const typed = $("liveTypeInput").value.trim();
  if (typed !== "LIVE") {
    msg.textContent = "LIVE yazmanız gerekir.";
    return;
  }
  if (PLAN_B) {
    msg.textContent = "Plan B: LIVE geçişi Telegram üzerinden yapılır (STEP 11).";
    return;
  }
  msg.textContent = "Sending…";
  try {
    const res = await fetch("/api/mode", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, apiHeaders),
      body: JSON.stringify({ confirm: "LIVE" }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    msg.textContent = "LIVE mode set.";
    fetchState();
  } catch (e) {
    msg.textContent = "Mod API'si henüz açık değil — LIVE'a geçilmedi.";
  }
});

function settingRange(key, value) {
  const ranges = (lastGood && lastGood.settings_ranges) || {};
  if (ranges[key]) return ranges[key];
  if (typeof value === "number") {
    return [Math.min(0, value), Math.max(value * 2, value + 1)];
  }
  return null;
}

function renderSettings(s) {
  const box = $("settingsList");
  box.innerHTML = "";
  const settings = s.settings || {};
  if (!Object.keys(settings).length) {
    box.appendChild(el(`<div class="empty-state">Loading settings…</div>`));
    return;
  }
  SETTING_GROUPS.forEach(group => {
    const values = settings[group];
    if (!values) return;
    const section = el(`<div class="settings-group" id="settings-${group}">
      <h3 class="sub-title">${esc(group)}</h3></div>`);
    Object.entries(values).forEach(([key, value]) => {
      const fullKey = group + "." + key;
      const range = settingRange(fullKey, value);
      const row = el(`<div class="setting-row">
        <div class="setting-label">${esc(key)}</div>
        <div class="setting-controls"></div>
        <div class="setting-note"></div></div>`);
      const controls = row.querySelector(".setting-controls");
      if (typeof value === "number" && range) {
        const slider = document.createElement("input");
        slider.type = "range";
        slider.min = range[0]; slider.max = range[1];
        slider.step = Number.isInteger(value) ? 1 : 0.1;
        slider.value = value;
        slider.disabled = PLAN_B;
        slider.setAttribute("aria-label", fullKey);
        const num = document.createElement("input");
        num.type = "number";
        num.className = "setting-number";
        num.value = value;
        num.step = slider.step;
        num.disabled = PLAN_B;
        num.setAttribute("aria-label", fullKey + " exact");
        slider.addEventListener("input", () => { num.value = slider.value; });
        num.addEventListener("input", () => {
          if (Number(num.value) >= range[0] && Number(num.value) <= range[1]) {
            slider.value = num.value;
          }
        });
        const save = async () => {
          const v = Number(num.value);
          const note = row.querySelector(".setting-note");
          if (Number.isNaN(v) || v < range[0] || v > range[1]) {
            note.textContent = `Aralık dışı: ${range[0]}–${range[1]}. Değişiklik reddedildi.`;
            num.value = value; slider.value = value;
            return;
          }
          if (PLAN_B) {
            note.textContent = "Plan B: ayar değişimi Telegram üzerinden yapılır (STEP 11).";
            num.value = value; slider.value = value;
            return;
          }
          try {
            const res = await fetch("/api/settings", {
              method: "POST",
              headers: Object.assign({ "Content-Type": "application/json" }, apiHeaders),
              body: JSON.stringify({ key: fullKey, value: v }),
            });
            if (!res.ok) throw new Error("HTTP " + res.status);
            note.textContent = "Saved.";
          } catch (e) {
            note.textContent = "Ayar API'si henüz açık değil — değişiklik kaydedilmedi.";
            num.value = value; slider.value = value;
          }
        };
        slider.addEventListener("change", save);
        num.addEventListener("change", save);
        controls.appendChild(slider);
        controls.appendChild(num);
      } else {
        const span = el(`<span class="value">${esc(value === null ? "—" : value)}</span>`);
        controls.appendChild(span);
      }
      if (fullKey === "brain.risk_per_trade_pct_live") {
        row.querySelector(".setting-note").textContent =
          "* user-approved override 2026-12-07 ($5 budget).";
      }
      section.appendChild(row);
    });
    box.appendChild(section);
  });
  if (PLAN_B) {
    $("settingsHint").textContent =
      "Kaydırıcı + tam sayı. Plan B'de değişiklik Telegram üzerinden yapılır (STEP 11).";
  }
}

/* ---- bell dot: new activity since last view ---- */
function renderBell(rows) {
  const seen = Number(localStorage.getItem("desk_seen_activity") || 0);
  $("bellDot").classList.toggle("hidden", rows.length <= seen);
}
$("bellBtn").addEventListener("click", () => {
  const n = (lastGood && lastGood.activity_rows || []).length;
  localStorage.setItem("desk_seen_activity", String(n));
  $("bellDot").classList.add("hidden");
  showScreen("activity");
});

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
const PLAN_B = !!DATA_PATH;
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
    updateFrameAge();
  } catch (e) {
    const row = $("errorRow");
    row.classList.remove("hidden");
    $("retryN").textContent = retryTimer;
    $("lastUpdate").textContent = lastGood ? (lastGood.updated_at || "—") : "never";
    // keep last good numbers on screen; retry in 5s
  }
}

async function fetchChart() {
  try {
    let points = [], marks = [];
    if (DATA_PATH) {
      const res = await fetch(`d/${DATA_PATH}/chart-${range}.json`, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const c = await res.json();
      points = c.points || []; marks = c.marks || [];
    } else {
      const res = await fetch(`/api/chart?range=${range}`, {
        cache: "no-store", headers: apiHeaders,
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const c = await res.json();
      points = c.points || []; marks = c.marks || [];
    }
    drawChart($("chart"), points, marks);
  } catch (e) {
    // keep the last drawn chart; the error row already reports the desk
  }
}

renderSettings({ settings: {} });
fetchState();
setInterval(fetchState, 5000);
setInterval(pollScreen, PLAN_B ? 15000 : 1000);
pollScreen();
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
