/* Heat-balance SVG charts — drawing rules from
   https://voluble-kitten-d39e2b.netlify.app/  (stacked gain/loss, 24h, scatter). */
const HEAT_START = "11/09", HEAT_END = "04/16";
const HB_NS = "http://www.w3.org/2000/svg";
const HB_NO_GAIN = ["coolSens", "coolLat"];
const HB_NO_LOSS = ["solar", "internal", "heating"];
const HB_LOAD = { H: ["heating"], C: ["coolSens", "coolLat"], M: [], R: [] };
const HB_FITC = ["#2E48A6", "#DE5A3A", "#5BB85C", "#8E6FC0", "#B5895A", "#F5A11E", "#E7A6DD"];
const HB_SNAME = { H: "暖房", C: "冷房", M: "中間", R: "選択" };

function hbEl(t, a) {
  const e = document.createElementNS(HB_NS, t);
  for (const k in a) e.setAttribute(k, a[k]);
  return e;
}
function hbTxt(x, y, s, o) {
  const t = hbEl("text", Object.assign({ x, y, "font-size": 10, fill: "var(--ink2)" }, o || {}));
  t.textContent = s;
  return t;
}
function hbNf(v, d) {
  return Number(v).toLocaleString("ja-JP", { minimumFractionDigits: d, maximumFractionDigits: d });
}
function hbLum(hex) {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
function hbCv(cat) { return (BAL_META[cat] && BAL_META[cat].color) || "#B0B0B0"; }
function hbJp(cat) { return (BAL_META[cat] && BAL_META[cat].jp) || cat; }
function hbUname(u) { return u === "kwh" ? "kWh" : u === "m2" ? "kWh/m²" : "kWh/m³"; }
function hbDec(u) { return u === "kwh" ? 0 : 1; }
function hbSe() { return state.hbSeason || "C"; }
function hbUnit1() { return state.hbUnit1 || (state.balDensity ? "m2" : "kwh"); }
function hbUnit2() { return state.hbUnit2 || hbUnit1(); }

function hbMdInSeason(md, se) {
  md = mdOnly(md);
  if (se === "C") return md >= COOL_START && md <= COOL_END;
  if (se === "H") return md >= HEAT_START || md <= HEAT_END;
  if (se === "M") return !hbMdInSeason(md, "C") && !hbMdInSeason(md, "H");
  return true;
}
function hbDayIndices(data) {
  const dates = (data || DATA).daily.dates;
  const se = hbSe();
  if (se === "R") {
    const out = [];
    const r0 = state.r0, r1 = state.r1;
    for (let i = r0; i <= r1; i++) if (i >= 0 && i < dates.length) out.push(i);
    return out;
  }
  const out = [];
  for (let i = 0; i < dates.length; i++) if (hbMdInSeason(dates[i], se)) out.push(i);
  return out;
}
function hbPeriodLabel() {
  const se = hbSe();
  if (se === "C") return `${COOL_START.replace("/", "/")} – ${COOL_END}（冷房期）`;
  if (se === "H") return `${HEAT_START} – ${HEAT_END}（年をまたぐ暖房期）`;
  if (se === "M") return "冷房期・暖房期以外（中間期）";
  if (!DATA) return "";
  return `${mdOnly(DATA.daily.dates[state.r0])} – ${mdOnly(DATA.daily.dates[state.r1])}（${state.r1 - state.r0 + 1}日）`;
}
function hbOrders() {
  const se = hbSe();
  const g = BAL_ORDER.filter(c => !HB_NO_GAIN.includes(c) && (se === "H" || se === "R" ? true : c !== "heating"));
  const l = BAL_ORDER.filter(c => !HB_NO_LOSS.includes(c) && (se === "C" || se === "R" ? true : c.slice(0, 4) !== "cool"));
  return { g, l };
}
function hbNorm(v, u, A, V) {
  if (u === "m2") return A > 0 ? v / A : v;
  if (u === "m3") return V > 0 ? v / V : v;
  return v;
}
function hbSize(data, zoneKey) {
  const zones = data.zones || [];
  const areaOf = k => {
    if (data === DATA) return zoneArea(k);
    const m = lookupMeta(data.zoneMeta, k);
    return (m && m.area > 0) ? m.area : 0;
  };
  const volOf = k => {
    if (data === DATA) return zoneVolume(k);
    const m = lookupMeta(data.zoneMeta, k);
    return (m && m.volume > 0) ? m.volume : 0;
  };
  if (zoneKey === "__HOUSE__") {
    const live = zones.filter(z => !(data === DATA && state.excludeBuffer && isBufferFloor(zoneFloor(z.key))));
    return {
      A: live.reduce((s, z) => s + areaOf(z.key), 0),
      V: live.reduce((s, z) => s + volOf(z.key), 0)
    };
  }
  return { A: areaOf(zoneKey), V: volOf(zoneKey) };
}
function hbSumGL(pz, cat, days) {
  const gl = pz && pz[cat];
  if (!gl) return [0, 0];
  let g = 0, l = 0;
  days.forEach(di => { g += gl.g[di] || 0; l += gl.l[di] || 0; });
  return [g / 1000, l / 1000];
}
function hbHourLoad(hourly, i, se) {
  if (!hourly) return 0;
  if (se === "C") return -((hourly.coolSens[i] || 0) + (hourly.coolLat[i] || 0));
  if (se === "H") return hourly.heating[i] || 0;
  if (se === "R") {
    const c = -((hourly.coolSens[i] || 0) + (hourly.coolLat[i] || 0));
    const h = hourly.heating[i] || 0;
    return Math.max(c, h);
  }
  let g = 0;
  BAL_ORDER.forEach(c => { const v = hourly[c] && hourly[c][i]; if (v > 0) g += v; });
  return g;
}
function hbHourGL(hourly, i) {
  const v = {};
  BAL_ORDER.forEach(c => {
    const x = hourly[c] ? hourly[c][i] || 0 : 0;
    v[c] = [x > 0 ? x : 0, x < 0 ? -x : 0];
  });
  return v;
}
function hbCases() {
  if (!DATA || !DATA.balance) return [];
  if (state.balZone === "__ALL__") {
    return balCompareRooms().map(z => ({
      id: z.key, label: z.en, sub: z.jp, data: DATA, zone: z.key
    }));
  }
  if (state.balZone === "__HOUSE__" && DATA2 && DATA2.balance) {
    return [
      { id: "A", label: DATA.srcLabel || "FILE A", sub: "", data: DATA, zone: "__HOUSE__" },
      { id: "B", label: DATA2.srcLabel || "FILE B", sub: "", data: DATA2, zone: "__HOUSE__" }
    ];
  }
  if (state.balZone === "__HOUSE__") {
    return [{ id: "HOUSE", label: "建物全体", sub: DATA.srcLabel || "", data: DATA, zone: "__HOUSE__" }];
  }
  const z = DATA.zones.find(z => z.key === state.balZone);
  return [{ id: state.balZone, label: z ? z.en : state.balZone, sub: z ? z.jp : "", data: DATA, zone: state.balZone }];
}
function hbPackCase(c) {
  const se = hbSe();
  const days = hbDayIndices(c.data);
  const pz = c.data.balance.perZone[c.zone];
  if (!pz) return null;
  const { A, V } = hbSize(c.data, c.zone);
  const per = {};
  BAL_ORDER.forEach(cat => { per[cat] = hbSumGL(pz, cat, days); });
  const hourly = c.data.balance.hourly && c.data.balance.hourly[c.zone];
  let peak = null, pday = null;
  if (hourly && days.length) {
    let bestI = -1, best = -1;
    days.forEach(di => {
      for (let h = 0; h < 24; h++) {
        const i = di * 24 + h;
        const v = hbHourLoad(hourly, i, se);
        if (v > best) { best = v; bestI = i; }
      }
    });
    if (bestI >= 0) {
      const di = Math.floor(bestI / 24), h = bestI % 24;
      const md = mdOnly(c.data.daily.dates[di]);
      const [mo, da] = md.split("/").map(Number);
      peak = { t: [mo, da, h], v: hbHourGL(hourly, bestI) };
      const v24 = {};
      BAL_ORDER.forEach(cat => { v24[cat] = []; });
      for (let hh = 0; hh < 24; hh++) {
        const gl = hbHourGL(hourly, di * 24 + hh);
        BAL_ORDER.forEach(cat => v24[cat].push(gl[cat]));
      }
      pday = { d: [mo, da], v: v24 };
    }
  }
  const daily = [];
  const oat = c.data.outdoor && c.data.outdoor.daily;
  days.forEach(di => {
    const md = mdOnly(c.data.daily.dates[di]);
    const [mo, da] = md.split("/").map(Number);
    const t = oat ? oat[di] : null;
    let load = 0;
    if (se === "H") load = (pz.heating && pz.heating.g[di] || 0) / 1000;
    else if (se === "M") load = 0;
    else load = ((pz.coolSens && pz.coolSens.l[di] || 0) + (pz.coolLat && pz.coolLat.l[di] || 0)) / 1000;
    daily.push([mo, da, t, load]);
  });
  return { ...c, A, V, per, peak, pday, daily, nDays: days.length };
}

function hbDrawStack(svg, x, bw, items, y, d, side) {
  let acc = 0; const small = [];
  items.forEach(it => {
    const v = it.v; if (v <= 0) return;
    const yb = y(acc), yt = y(acc + v);
    svg.appendChild(hbEl("rect", { x, y: yt, width: bw, height: yb - yt, fill: it.c }));
    if (yb - yt >= 10.5) {
      svg.appendChild(hbTxt(x + bw / 2, (yb + yt) / 2 + 3.2, hbNf(v, d), {
        "text-anchor": "middle", "font-size": 9, "font-weight": 600,
        fill: hbLum(it.c) > 0.62 ? "#3D3D3D" : "#FFFFFF"
      }));
    } else {
      small.push({ y: (yb + yt) / 2, v, c: it.c });
    }
    acc += v;
  });
  small.sort((a, b) => a.y - b.y);
  let prev = -1e9;
  small.forEach(o => {
    const yy = Math.max(o.y, prev + 9.5); prev = yy;
    const xa = side < 0 ? x : x + bw, xb = xa + side * 9;
    svg.appendChild(hbEl("path", { d: `M${xa},${o.y}L${xb},${yy}`, stroke: o.c, "stroke-width": 1, fill: "none" }));
    svg.appendChild(hbTxt(xb + side * 2, yy + 2.9, hbNf(o.v, d), {
      "text-anchor": side < 0 ? "end" : "start", "font-size": 8, "font-weight": 600, fill: "#3D3D3D"
    }));
  });
  return acc;
}

function hbLegend(id, cats) {
  const el = document.getElementById(id); if (!el) return;
  el.innerHTML = cats.map(c =>
    `<span class="li"><i style="background:${hbCv(c)}"></i>${hbJp(c)}</span>`).join("");
}

function hbDrawPeriod(rows, ORD_G, ORD_L) {
  const svg = document.getElementById("svg1"); if (!svg) return;
  svg.innerHTML = "";
  const U = hbUnit1(), n = Math.max(1, rows.length);
  const W = Math.max(640, 220 * n), H = 470, L = 54, R = 14, T = 28, B = 44, iw = (W - L - R) / n;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  let mx = 0;
  rows.forEach(m => {
    let g = 0, l = 0;
    ORD_G.forEach(c => g += hbNorm(m.per[c][0], U, m.A, m.V));
    ORD_L.forEach(c => l += hbNorm(m.per[c][1], U, m.A, m.V));
    mx = Math.max(mx, g, l);
  });
  mx = Math.max(mx, 1e-6);
  const step = Math.pow(10, Math.floor(Math.log10(mx))) / 2;
  mx = Math.ceil(mx / step) * step;
  const y = v => T + (H - T - B) * (1 - v / mx);
  for (let i = 0; i <= 5; i++) {
    const v = mx * i / 5;
    svg.appendChild(hbEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "var(--grid)" }));
    svg.appendChild(hbTxt(L - 8, y(v) + 3, hbNf(v, hbDec(U)), { "text-anchor": "end", fill: "var(--tick)" }));
  }
  rows.forEach((m, i) => {
    const x0 = L + i * iw, bw = Math.min(58, iw * 0.3), gap = 18;
    const gx = x0 + iw / 2 - bw - gap / 2, lx = x0 + iw / 2 + gap / 2;
    const gt = hbDrawStack(svg, gx, bw, ORD_G.map(c => ({ c: hbCv(c), v: hbNorm(m.per[c][0], U, m.A, m.V) })), y, hbDec(U), -1);
    const lt = hbDrawStack(svg, lx, bw, ORD_L.map(c => ({ c: hbCv(c), v: hbNorm(m.per[c][1], U, m.A, m.V) })), y, hbDec(U), 1);
    svg.appendChild(hbTxt(gx + bw / 2, y(gt) - 6, hbNf(gt, hbDec(U)), { "text-anchor": "middle", "font-size": 10.5, fill: "var(--ink)", "font-weight": 600 }));
    svg.appendChild(hbTxt(lx + bw / 2, y(lt) - 6, hbNf(lt, hbDec(U)), { "text-anchor": "middle", "font-size": 10.5, fill: "var(--ink)", "font-weight": 600 }));
    svg.appendChild(hbTxt(gx + bw / 2, H - B + 14, "取得", { "text-anchor": "middle", "font-size": 9.5, fill: "var(--ink3)" }));
    svg.appendChild(hbTxt(lx + bw / 2, H - B + 14, "損失", { "text-anchor": "middle", "font-size": 9.5, fill: "var(--ink3)" }));
    svg.appendChild(hbTxt(x0 + iw / 2, H - B + 31, m.label, { "text-anchor": "middle", "font-size": 12, fill: "var(--ink)", "font-weight": 600 }));
  });
  svg.appendChild(hbEl("line", { x1: L, x2: W - R, y1: y(0), y2: y(0), stroke: "var(--rule2)" }));
  svg.appendChild(hbTxt(L - 8, 12, hbUname(U), { "text-anchor": "end", "font-size": 9.5, fill: "var(--ink3)" }));
}

function hbDrawPeak(rows, ORD_G, ORD_L) {
  const wrap = document.getElementById("hbPeakWrap");
  const svg = document.getElementById("svg2");
  const se = hbSe();
  const have = rows.filter(m => m.peak);
  if (!have.length) {
    if (wrap) wrap.style.display = "none";
    return;
  }
  if (wrap) wrap.style.display = "";
  svg.innerHTML = "";
  const n = have.length;
  const W = Math.max(640, 220 * n), H = 400, L = 58, R = 14, T = 28, B = 44, iw = (W - L - R) / n;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  let mx = 0;
  have.forEach(m => {
    let g = 0, l = 0;
    ORD_G.forEach(c => g += m.peak.v[c][0]);
    ORD_L.forEach(c => l += m.peak.v[c][1]);
    mx = Math.max(mx, g, l);
  });
  mx = Math.max(mx, 1);
  const step = Math.pow(10, Math.floor(Math.log10(mx))) / 2;
  mx = Math.ceil(mx / step) * step;
  const y = v => T + (H - T - B) * (1 - v / mx);
  for (let i = 0; i <= 5; i++) {
    const v = mx * i / 5;
    svg.appendChild(hbEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "var(--grid)" }));
    svg.appendChild(hbTxt(L - 8, y(v) + 3, hbNf(v, 0), { "text-anchor": "end", fill: "var(--tick)" }));
  }
  have.forEach((m, i) => {
    const pk = m.peak, p = pk.v, x0 = L + i * iw, bw = Math.min(58, iw * 0.3), gap = 18;
    const gx = x0 + iw / 2 - bw - gap / 2, lx = x0 + iw / 2 + gap / 2;
    const gt = hbDrawStack(svg, gx, bw, ORD_G.map(c => ({ c: hbCv(c), v: p[c][0] })), y, 0, -1);
    const lt = hbDrawStack(svg, lx, bw, ORD_L.map(c => ({ c: hbCv(c), v: p[c][1] })), y, 0, 1);
    svg.appendChild(hbTxt(gx + bw / 2, y(gt) - 6, hbNf(gt, 0), { "text-anchor": "middle", "font-size": 10.5, fill: "var(--ink)", "font-weight": 600 }));
    svg.appendChild(hbTxt(lx + bw / 2, y(lt) - 6, hbNf(lt, 0), { "text-anchor": "middle", "font-size": 10.5, fill: "var(--ink)", "font-weight": 600 }));
    svg.appendChild(hbTxt(x0 + iw / 2, H - B + 14, `${pk.t[0]}/${pk.t[1]} ${pk.t[2]}時`, { "text-anchor": "middle", "font-size": 9.5, fill: "var(--ink3)" }));
    svg.appendChild(hbTxt(x0 + iw / 2, H - B + 31, m.label, { "text-anchor": "middle", "font-size": 12, fill: "var(--ink)", "font-weight": 600 }));
  });
  svg.appendChild(hbEl("line", { x1: L, x2: W - R, y1: y(0), y2: y(0), stroke: "var(--rule2)" }));
  svg.appendChild(hbTxt(L - 8, 12, "Wh", { "text-anchor": "end", "font-size": 9.5, fill: "var(--ink3)" }));

  const loadKeys = se === "H" ? ["heating"] : (se === "M" ? [] : ["coolSens", "coolLat"]);
  const key = HB_SNAME[se] || "";
  let h = `<thead><tr><th></th><th>日時</th><th>${se === "M" ? "取得 合計 W" : key + "負荷 W"}</th><th>W/m²</th><th>最大成分（取得）</th><th>最大成分（損失）</th></tr></thead><tbody>`;
  have.forEach(m => {
    const pk = m.peak, p = pk.v;
    let load = 0;
    if (se === "M") ORD_G.forEach(c => load += p[c][0]);
    else if (se === "H") load = p.heating[0];
    else if (se === "R") load = Math.max(p.heating[0], (p.coolSens[1] || 0) + (p.coolLat[1] || 0));
    else load = (p.coolSens[1] || 0) + (p.coolLat[1] || 0);
    let bg = ["", 0], bl = ["", 0];
    ORD_G.forEach(c => { if (!loadKeys.includes(c) && p[c][0] > bg[1]) bg = [c, p[c][0]]; });
    ORD_L.forEach(c => { if (!loadKeys.includes(c) && p[c][1] > bl[1]) bl = [c, p[c][1]]; });
    h += `<tr><th>${escHtml(m.label)}</th><td>${pk.t[0]}/${pk.t[1]} ${pk.t[2]}時</td>` +
      `<td style="font-weight:600">${hbNf(load, 0)}</td><td>${m.A ? hbNf(load / m.A, 1) : "—"}</td>` +
      `<td><span class="chip" style="background:${hbCv(bg[0])}"></span>${hbJp(bg[0])} ${hbNf(bg[1], 0)}</td>` +
      `<td><span class="chip" style="background:${hbCv(bl[0])}"></span>${hbJp(bl[0])} ${hbNf(bl[1], 0)}</td></tr>`;
  });
  document.getElementById("tblPeak").innerHTML = h + "</tbody>";
}

function hbDrawProfiles(rows, ORD_G, ORD_L) {
  const box = document.getElementById("profiles");
  const wrap = document.getElementById("hbProfWrap");
  const have = rows.filter(m => m.pday);
  if (!box) return;
  box.innerHTML = "";
  if (!have.length) { if (wrap) wrap.style.display = "none"; return; }
  if (wrap) wrap.style.display = "";
  let mx = 0;
  have.forEach(m => {
    const v = m.pday.v;
    for (let h = 0; h < 24; h++) {
      let g = 0, l = 0;
      ORD_G.forEach(c => g += v[c][h][0]);
      ORD_L.forEach(c => l += v[c][h][1]);
      mx = Math.max(mx, g, l);
    }
  });
  mx = Math.max(mx, 1);
  const step = Math.pow(10, Math.floor(Math.log10(mx))) / 2;
  mx = Math.ceil(mx / step) * step;
  have.forEach(m => {
    const pd = m.pday, v = pd.v;
    const W = 380, H = 210, L = 44, R = 8, T = 10, B = 26, mid = T + (H - T - B) / 2, half = (H - T - B) / 2;
    const y = val => mid - val / mx * half, bw = (W - L - R) / 24;
    const d = document.createElement("div"); d.className = "plot";
    const head = document.createElement("div"); head.className = "p-head";
    head.innerHTML = `<span class="nm">${escHtml(m.label)}</span><span class="sub">${pd.d[0]}/${pd.d[1]}</span>`;
    const svg = hbEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" });
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    [-1, -0.5, 0.5, 1].forEach(f => {
      svg.appendChild(hbEl("line", { x1: L, x2: W - R, y1: y(mx * f), y2: y(mx * f), stroke: "var(--grid)" }));
    });
    [1, 0.5, 0, -0.5, -1].forEach(f => {
      svg.appendChild(hbTxt(L - 6, y(mx * f) + 3, hbNf(mx * f, 0), { "text-anchor": "end", "font-size": 8.5, fill: "var(--tick)" }));
    });
    for (let h = 0; h < 24; h++) {
      const x = L + h * bw + 0.6, w = bw - 1.2;
      let acc = 0;
      ORD_G.forEach(c => {
        const val = v[c][h][0]; if (val <= 0) return;
        svg.appendChild(hbEl("rect", { x, y: y(acc + val), width: w, height: y(acc) - y(acc + val), fill: hbCv(c) }));
        acc += val;
      });
      acc = 0;
      ORD_L.forEach(c => {
        const val = v[c][h][1]; if (val <= 0) return;
        svg.appendChild(hbEl("rect", { x, y: mid + acc / mx * half, width: w, height: val / mx * half, fill: hbCv(c) }));
        acc += val;
      });
      if (h % 6 === 0) svg.appendChild(hbTxt(x + w / 2, H - B + 16, h + "時", { "text-anchor": "middle", "font-size": 8.5, fill: "var(--ink3)" }));
    }
    svg.appendChild(hbEl("line", { x1: L, x2: W - R, y1: mid, y2: mid, stroke: "var(--ink3)" }));
    svg.appendChild(hbTxt(L - 6, T + 6, "Wh", { "text-anchor": "end", "font-size": 8.5, fill: "var(--ink3)" }));
    d.appendChild(head); d.appendChild(svg); box.appendChild(d);
  });
}

function hbFit(pts) {
  const n = pts.length; if (n < 2) return { a: 0, b: 0, x0: NaN, r2: 0 };
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  pts.forEach(p => { sx += p[2]; sy += p[3]; sxx += p[2] * p[2]; sxy += p[2] * p[3]; });
  const den = n * sxx - sx * sx;
  if (Math.abs(den) < 1e-9) return { a: 0, b: sy / n, x0: NaN, r2: 0 };
  const a = (n * sxy - sx * sy) / den, b = (sy - a * sx) / n;
  const my = sy / n; let ss = 0, sr = 0;
  pts.forEach(p => { ss += (p[3] - my) ** 2; sr += (p[3] - (a * p[2] + b)) ** 2; });
  return { a, b, x0: a !== 0 ? -b / a : NaN, r2: ss > 0 ? 1 - sr / ss : 0 };
}

function hbDrawScatter(rows) {
  const wrap = document.getElementById("sec4");
  const se = hbSe();
  const usable = rows.map(m => ({
    ...m,
    pts: (m.daily || []).filter(p => p[2] != null && isFinite(p[2]) && isFinite(p[3]))
  })).filter(m => m.pts.length >= 3);
  if (!wrap) return;
  if (se === "M" || !usable.length) { wrap.style.display = "none"; return; }
  wrap.style.display = "";
  const box = document.getElementById("scatters"); box.innerHTML = "";
  let tmin = 99, tmax = -99, lmax = 0;
  usable.forEach(m => m.pts.forEach(p => {
    tmin = Math.min(tmin, p[2]); tmax = Math.max(tmax, p[2]); lmax = Math.max(lmax, p[3]);
  }));
  tmin = Math.floor(tmin) - 1; tmax = Math.ceil(tmax) + 1;
  lmax = Math.max(lmax, 1);
  const step = Math.pow(10, Math.floor(Math.log10(lmax))) / 2;
  lmax = Math.ceil(lmax / step) * step;
  const F = {};
  usable.forEach(m => {
    const pts = m.pts, f = hbFit(pts); F[m.id] = f;
    const W = 380, H = 250, L = 44, R = 10, T = 12, B = 32;
    const X = t => L + (W - L - R) * (t - tmin) / (tmax - tmin);
    const Y = v => T + (H - T - B) * (1 - v / lmax);
    const d = document.createElement("div"); d.className = "plot";
    const head = document.createElement("div"); head.className = "p-head";
    const x0 = isFinite(f.x0) ? hbNf(f.x0, 1) + " ℃" : "—";
    head.innerHTML = `<span class="nm">${escHtml(m.label)}</span><span class="sub">傾き ${hbNf(f.a, 1)} kWh/K ・ バランス点 ${x0}</span>`;
    const svg = hbEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" });
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    for (let i = 0; i <= 4; i++) {
      const v = lmax * i / 4;
      svg.appendChild(hbEl("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: "var(--grid)" }));
      svg.appendChild(hbTxt(L - 6, Y(v) + 3, hbNf(v, 0), { "text-anchor": "end", "font-size": 8.5, fill: "var(--tick)" }));
    }
    for (let t = Math.ceil(tmin / 5) * 5; t <= tmax; t += 5) {
      svg.appendChild(hbEl("line", { x1: X(t), x2: X(t), y1: T, y2: H - B, stroke: "var(--grid)" }));
      svg.appendChild(hbTxt(X(t), H - B + 14, t, { "text-anchor": "middle", "font-size": 8.5, fill: "var(--ink3)" }));
    }
    pts.forEach(p => svg.appendChild(hbEl("circle", {
      cx: X(p[2]), cy: Y(p[3]), r: 2.1,
      fill: se === "H" ? "var(--heating)" : "var(--coolSens)", "fill-opacity": .32
    })));
    svg.appendChild(hbEl("line", {
      x1: X(tmin), y1: Y(f.a * tmin + f.b), x2: X(tmax), y2: Y(f.a * tmax + f.b),
      stroke: "var(--ink)", "stroke-width": 1.4
    }));
    if (isFinite(f.x0) && f.x0 >= tmin && f.x0 <= tmax) {
      svg.appendChild(hbEl("circle", { cx: X(f.x0), cy: Y(0), r: 4, fill: "#fff", stroke: "var(--ink)", "stroke-width": 1.4 }));
    }
    svg.appendChild(hbTxt(W - R, H - B + 14, "日平均外気温 ℃", { "text-anchor": "end", "font-size": 8.5, fill: "var(--ink3)" }));
    d.appendChild(head); d.appendChild(svg); box.appendChild(d);
  });

  const svg = document.getElementById("svgFit"); svg.innerHTML = "";
  const W = 1180, H = 300, L = 54, R = 110, T = 14, B = 34;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const X = t => L + (W - L - R) * (t - tmin) / (tmax - tmin);
  const Y = v => T + (H - T - B) * (1 - v / lmax);
  for (let i = 0; i <= 4; i++) {
    const v = lmax * i / 4;
    svg.appendChild(hbEl("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: "var(--grid)" }));
    svg.appendChild(hbTxt(L - 8, Y(v) + 3, hbNf(v, 0), { "text-anchor": "end", fill: "var(--tick)" }));
  }
  for (let t = Math.ceil(tmin / 5) * 5; t <= tmax; t += 5) {
    svg.appendChild(hbEl("line", { x1: X(t), x2: X(t), y1: T, y2: H - B, stroke: "var(--grid)" }));
    svg.appendChild(hbTxt(X(t), H - B + 16, t + "℃", { "text-anchor": "middle", fill: "var(--ink3)" }));
  }
  usable.forEach((m, i) => {
    const f = F[m.id];
    svg.appendChild(hbEl("line", {
      x1: X(tmin), y1: Y(f.a * tmin + f.b), x2: X(tmax), y2: Y(f.a * tmax + f.b),
      stroke: HB_FITC[i % HB_FITC.length], "stroke-width": 1.8
    }));
    svg.appendChild(hbTxt(W - R + 10, Y(f.a * tmax + f.b) + 4, m.label, {
      "font-size": 11, fill: HB_FITC[i % HB_FITC.length], "font-weight": 600
    }));
  });
  let h = `<thead><tr><th></th><th>傾き kWh/K</th><th>傾き Wh/K·m²</th><th>バランス点 ℃</th><th>R²</th><th>期間合計 kWh</th></tr></thead><tbody>`;
  usable.forEach((m, i) => {
    const f = F[m.id], tot = m.pts.reduce((s, p) => s + p[3], 0);
    h += `<tr><th><span class="chip" style="background:${HB_FITC[i % HB_FITC.length]}"></span>${escHtml(m.label)}</th>` +
      `<td>${hbNf(f.a, 1)}</td><td>${m.A ? hbNf(Math.abs(f.a) * 1000 / m.A, 1) : "—"}</td>` +
      `<td style="font-weight:600">${isFinite(f.x0) ? hbNf(f.x0, 1) : "—"}</td>` +
      `<td>${hbNf(f.r2, 3)}</td><td>${hbNf(tot, 0)}</td></tr>`;
  });
  document.getElementById("tblFit").innerHTML = h + "</tbody>";
}

function hbDrawTable(rows, ORD_G, ORD_L) {
  const u = hbUnit2(), d = hbDec(u), se = hbSe();
  let h = "<thead><tr><th>成分</th>";
  rows.forEach(m => h += `<th>${escHtml(m.label)}</th>`);
  h += "</tr></thead><tbody>";
  [["取得", ORD_G, 0], ["損失", ORD_L, 1]].forEach(([lab, ord, gi]) => {
    h += `<tr class="sum"><th>${lab}</th>`;
    rows.forEach(m => {
      let s = 0; ord.forEach(c => s += hbNorm(m.per[c][gi], u, m.A, m.V));
      h += `<td>${hbNf(s, d)}</td>`;
    });
    h += "</tr>";
    ord.forEach(c => {
      h += `<tr><th><span class="chip" style="background:${hbCv(c)}"></span>${hbJp(c)}</th>`;
      rows.forEach(m => {
        const v = hbNorm(m.per[c][gi], u, m.A, m.V);
        h += `<td>${v > 0.05 ? hbNf(v, d) : "—"}</td>`;
      });
      h += "</tr>";
    });
  });
  h += `<tr class="sum"><th>空調床面積 m²</th>`;
  rows.forEach(m => h += `<td>${m.A ? hbNf(m.A, 1) : "—"}</td>`);
  h += `</tr><tr class="sum"><th>気積 m³</th>`;
  rows.forEach(m => h += `<td>${m.V ? hbNf(m.V, 1) : "—"}</td>`);
  h += "</tr>";
  document.getElementById("tbl").innerHTML = h + "</tbody>";

  const b = document.getElementById("banner");
  const loadKeys = se === "H" ? ["heating"] : ["coolSens", "coolLat"];
  const arr = rows.map(m => {
    let ld = 0;
    loadKeys.forEach(c => ld += se === "H" ? m.per[c][0] : m.per[c][1]);
    return { m, load: ld, a: m.A };
  }).filter(x => x.a > 0);
  if (se === "M") {
    b.innerHTML = "<h3>中間期の読みどころ</h3>" +
      "<p>暖房期・冷房期の外側です。IdealLoads が止まっていれば空調成分はほぼゼロで、<b>取得と損失は外皮・換気・蓄熱だけで釣り合います</b>。</p>" +
      "<p>通風をモデル化していない場合、日中の取得が実態より高く出ることがあります。</p>";
  } else if (arr.length) {
    const dens = x => x.load / x.a;
    const hi = arr.reduce((x, y) => dens(y) > dens(x) ? y : x);
    const lo = arr.reduce((x, y) => dens(y) < dens(x) ? y : x);
    const side = se === "H" ? "取得側の暖房全熱" : "損失側の冷房（顕熱＋潜熱）";
    b.innerHTML = `<h3>${HB_SNAME[se] || ""}期の読みどころ</h3>` +
      `<p>${side}が、機械が運ばなければならない熱量です。原単位で最大は <b>${escHtml(hi.m.label)}（${hbNf(dens(hi), 1)} kWh/m²）</b>` +
      (arr.length > 1 ? `、最小は <b>${escHtml(lo.m.label)}（${hbNf(dens(lo), 1)} kWh/m²）</b>` : "") + "。</p>" +
      (se === "C"
        ? "<p>取得側は <b>透過日射と内部発熱</b>が二本柱になりやすく、損失側は冷房がほとんどを占めます。窓は透過日射を差し引いた純熱移動です。</p>"
        : "<p>取得側で内部発熱が日射を上回ることが暖房期の特徴です。損失は外皮貫流と換気の比重が大きくなります。</p>");
  } else {
    b.innerHTML = "";
  }
}

function hbSetPressed(id, v) {
  const g = document.getElementById(id); if (!g) return;
  [...g.querySelectorAll("button")].forEach(x => {
    const on = x.dataset.v === v;
    x.setAttribute("aria-pressed", on ? "true" : "false");
    x.classList.toggle("on", on);
  });
}

function hbRedraw() {
  const sec = document.getElementById("balanceSection");
  if (!DATA || !DATA.balance) { if (sec) sec.style.display = "none"; return; }
  if (sec) sec.style.display = "block";
  const hideRooms = document.getElementById("balRoomChips");
  if (hideRooms && state.balZone !== "__ALL__") { hideRooms.style.display = "none"; }
  const { g: ORD_G, l: ORD_L } = hbOrders();
  const se = hbSe();
  const rows = hbCases().map(hbPackCase).filter(Boolean);
  const drop = se === "H" ? ["coolSens", "coolLat"] : (se === "M" ? ["heating", "coolSens", "coolLat"] : ["heating"]);
  const uniq = BAL_ORDER.filter(c => !drop.includes(c));
  ["lg1", "lg2", "lg3"].forEach(id => hbLegend(id, uniq));
  const h1t = document.getElementById("h1t");
  const h1j = document.getElementById("h1j");
  const h2j = document.getElementById("h2j");
  const h5j = document.getElementById("h5j");
  const periodTxt = document.getElementById("periodTxt");
  const lead1 = document.getElementById("lead1");
  if (h1t) h1t.textContent = se === "M" ? "Shoulder Period" : se === "H" ? "Heating Period" : se === "R" ? "Selected Period" : "Cooling Period";
  if (h1j) h1j.textContent = se === "M" ? "中間期の熱収支" : se === "H" ? "暖房期間の熱収支" : se === "R" ? "選択期間の熱収支" : "冷房期間の熱収支";
  if (h2j) h2j.textContent = se === "M" ? "熱取得が最大の1時間帯" : se === "H" ? "暖房負荷が最大の1時間帯" : "冷房負荷が最大の1時間帯";
  if (h5j) h5j.textContent = (se === "M" ? "中間期" : se === "H" ? "暖房期間" : se === "R" ? "選択期間" : "冷房期間") + " 内訳表";
  if (periodTxt) periodTxt.innerHTML = `<b>${HB_SNAME[se] || ""}期</b> ${hbPeriodLabel()} · ${rows[0] ? rows[0].nDays : 0}日`;
  if (lead1) {
    lead1.textContent = se === "M"
      ? "この期間は暖房も冷房も現れない想定です。"
      : (se === "H" ? "取得側の暖房全熱が、機械が運ばなければならない熱量です。"
        : "損失側の冷房（顕熱＋潜熱）が、機械が運ばなければならない熱量です。");
  }
  hbSetPressed("segSeason", se);
  hbSetPressed("segBalUnit", hbUnit1());
  hbSetPressed("segUnit2", hbUnit2());
  if (!rows.length) return;
  hbDrawPeriod(rows, ORD_G, ORD_L);
  hbDrawPeak(rows, ORD_G, ORD_L);
  hbDrawProfiles(rows, ORD_G, ORD_L);
  hbDrawScatter(rows);
  hbDrawTable(rows, ORD_G, ORD_L);
  const note = document.getElementById("balanceNote");
  if (note) {
    const hourly = !!(DATA.balance.hourly);
    note.textContent = hourly
      ? ""
      : "このデータは日別積算のみです。ピーク時別・24h は eplusout.sql をドロップすると出ます。外気温感度は SQL の外気温か EPW が必要です。";
  }
}

function hbWireSeg(id, cb) {
  const g = document.getElementById(id); if (!g) return;
  g.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    cb(b.dataset.v);
  });
}

function hbInit() {
  hbWireSeg("segSeason", v => {
    state.hbSeason = v;
    if (v === "C" && DATA) setRangeByMD(COOL_START, COOL_END);
    hbRedraw();
    savePrefs();
  });
  hbWireSeg("segBalUnit", v => {
    state.hbUnit1 = v;
    state.balDensity = v === "m2";
    hbRedraw();
    savePrefs();
  });
  hbWireSeg("segUnit2", v => {
    state.hbUnit2 = v;
    hbRedraw();
    savePrefs();
  });
  addEventListener("resize", () => { if (DATA && DATA.balance) hbRedraw(); });
}
hbInit();
