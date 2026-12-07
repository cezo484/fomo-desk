/* chart.js — hand-drawn <canvas> chart (STEP 10, STEP 4 skeleton).
   devicePixelRatio aware. Draws the balance line from state points plus
   marks above the line ("Bought X" blue, "+$N" green, "-25% · -$N" red).
   Empty points -> flat baseline + "no data yet" (never a made-up number). */

function drawChart(canvas, points, marks) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || canvas.parentElement.clientWidth || 360;
  const h = 180;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(235,235,245,0.15)";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(0, h - 24);
  ctx.lineTo(w, h - 24);
  ctx.stroke();
  ctx.setLineDash([]);

  if (!points || points.length < 2) {
    ctx.fillStyle = "rgba(235,235,245,0.3)";
    ctx.font = "13px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("No chart data yet — first PAPER night fills this in", w / 2, h / 2);
    return;
  }

  const vals = points.map(p => p.v);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = (max - min) || 1;
  const x = i => (i / (points.length - 1)) * (w - 8) + 4;
  const y = v => h - 24 - ((v - min) / span) * (h - 48);

  // gradient under the line (chart only — cards never get gradients)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(0,211,90,0.25)");
  grad.addColorStop(1, "rgba(0,211,90,0)");
  ctx.beginPath();
  ctx.moveTo(x(0), y(vals[0]));
  points.forEach((p, i) => ctx.lineTo(x(i), y(p.v)));
  ctx.lineTo(x(points.length - 1), h - 24);
  ctx.lineTo(x(0), h - 24);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(x(0), y(vals[0]));
  points.forEach((p, i) => ctx.lineTo(x(i), y(p.v)));
  ctx.strokeStyle = "#00d35a";
  ctx.lineWidth = 2;
  ctx.stroke();

  // marks above the line; a later mark moves up a row, never overlaps
  (marks || []).forEach((m, i) => {
    ctx.font = "600 11px -apple-system, sans-serif";
    ctx.textAlign = "center";
    const tw = ctx.measureText(m.label).width;
    let mx = x(Math.min(m.i, points.length - 1));
    mx = Math.max(tw / 2 + 4, Math.min(w - tw / 2 - 4, mx));
    let my = y(vals[Math.min(m.i, points.length - 1)]) - 14 - (i % 2) * 16;
    if (my < 12) my = 12; // never clip off the top of the canvas
    ctx.fillStyle = m.color || "#64d2ff";
    ctx.fillText(m.label, mx, my);
  });
}
