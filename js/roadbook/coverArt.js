// Zeichnet Cover und Vorschaubilder als SVG – ohne fremde Bilder, alles selbst gezeichnet.
//
// Die Berg-Silhouette ist IMMER das echte Höhenprofil der Route(n). Regionsbezug aus den Daten:
// - tiefster Punkt nahe Meereshöhe → Meer/Wellen
// - höchster Punkt im Hochgebirge → Schnee auf den Gipfeln
// Stile: vintage (nostalgisches Plakat), sketch (Bleistiftskizze), modern (Farbflächen), topo (Höhenlinien).
// Zahlen auf dem Cover kommen aus den gespeicherten Routendaten (nichts erfunden).

import { buildProfile } from '../logic/profile.js';

export const COVER_STYLES = [
  { id: 'vintage', label: 'Vintage-Plakat' },
  { id: 'sketch', label: 'Skizze' },
  { id: 'modern', label: 'Modern' },
  { id: 'topo', label: 'Topo-Karte' },
];

const W = 840;   // Cover-Breite (A4-Verhältnis 210 : 297)
const H = 1188;

// ---------- Zufall mit Startwert (gleicher Startwert → gleiches Bild) ----------
export function seededRandom(seedText) {
  let h = 1779033703 ^ String(seedText).length;
  for (const ch of String(seedText)) {
    h = Math.imul(h ^ ch.charCodeAt(0), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Höhenprofil → Silhouette ----------
// routes: Liste von Koordinatenlisten [[lon, lat, ele], …] (mehrere Etappen werden aneinandergehängt)
export function silhouetteFrom(coordinateLists, samples = 160) {
  const points = [];
  let offset = 0;
  for (const coords of coordinateLists) {
    if (!coords?.length) continue;
    const profile = buildProfile(coords);
    for (const p of profile) if (Number.isFinite(p.ele)) points.push({ d: offset + p.dist, e: p.ele });
    offset += profile[profile.length - 1].dist;
  }
  if (points.length < 2) return null;
  const minEle = Math.min(...points.map((p) => p.e));
  const maxEle = Math.max(...points.map((p) => p.e));
  const total = points[points.length - 1].d;
  // In gleich breite Abschnitte teilen, je Abschnitt die größte Höhe (wirkt wie Berge)
  const bins = Array.from({ length: samples }, () => -Infinity);
  for (const p of points) {
    const i = Math.min(samples - 1, Math.floor((p.d / total) * samples));
    bins[i] = Math.max(bins[i], p.e);
  }
  for (let i = 0; i < samples; i++) if (bins[i] === -Infinity) bins[i] = i > 0 ? bins[i - 1] : minEle;
  // leicht glätten
  const smooth = bins.map((_, i) => {
    let sum = 0; let n = 0;
    for (let k = -2; k <= 2; k++) { const v = bins[i + k]; if (v !== undefined) { sum += v; n++; } }
    return sum / n;
  });
  const range = Math.max(maxEle - minEle, 50);
  return {
    values: smooth.map((e) => (e - minEle) / range),
    minEle: Math.round(minEle),
    maxEle: Math.round(maxEle),
    coastal: minEle < 40,
    alpine: maxEle > 1400,
  };
}

// ---------- Themen aus dem Ordner-/Routennamen (nur für die Optik) ----------
export function themeFromName(name = '') {
  const n = name.toLowerCase();
  if (/(trainingslager|training|camp|intervall|grundlage|kilometer sammeln|block)/.test(n)) return 'training';
  if (/(mallorca|insel|meer|küste|kueste|strand|gardasee|see\b|riviera|costa|côte|kanaren|teneriffa|gran canaria|sardinien|korsika|kroatien)/.test(n)) return 'sea';
  if (/(alpen|pass|pässe|dolomit|stelvio|großglockner|grossglockner|berg|gebirge|tirol|schweiz|pyren)/.test(n)) return 'alps';
  if (/(giro|tour|klassiker|retro|nostalg|eroica|vintage)/.test(n)) return 'classic';
  return null;
}

// ---------- Cover ----------
// options: { style, silhouette, title, kicker, subtitle, stats: [Text, …], seed }
export function coverSvg(options) {
  const style = options.style || 'vintage';
  const rnd = seededRandom(`${options.seed}|${style}`);
  const sil = options.silhouette || genericSilhouette(rnd);
  const draw = { vintage: vintageCover, sketch: sketchCover, modern: modernCover, topo: topoCover }[style] || vintageCover;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="cover-svg" preserveAspectRatio="xMidYMid slice">${draw(options, sil, rnd)}</svg>`;
}

function vintageCover(o, sil, rnd) {
  const palettes = [
    { paper: '#f3e6c8', sun: '#e9a23b', far: '#a9c2a3', mid: '#6c9a8b', near: '#2f5d62', accent: '#b5402a', ink: '#2d2a26' },
    { paper: '#f1e4cf', sun: '#d8573c', far: '#c9b48a', mid: '#8f7d5c', near: '#4b3f30', accent: '#1f4e5f', ink: '#24201b' },
    { paper: '#efe2c2', sun: '#f2c14e', far: '#9fb7c8', mid: '#5f7f99', near: '#2c3e50', accent: '#c0392b', ink: '#1e1e1e' },
  ];
  const c = pick(palettes, rnd);
  const base = 900;
  const sunX = 420 + (rnd() - 0.5) * 300;
  let s = `<defs>
    <pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="${c.ink}" opacity="0.10"/></pattern>
    <clipPath id="sunclip"><rect x="0" y="0" width="${W}" height="${base - 120}"/></clipPath>
    ${snowClip(sil, base, 420)}
  </defs>
  <rect width="${W}" height="${H}" fill="${c.paper}"/>
  <g clip-path="url(#sunclip)"><circle cx="${sunX}" cy="470" r="190" fill="${c.sun}"/>
    ${[0, 1, 2, 3, 4].map((i) => `<rect x="0" y="${520 + i * 34}" width="${W}" height="${8 + i * 3}" fill="${c.paper}"/>`).join('')}
  </g>`;
  s += mountainLayers(sil, rnd, base, [
    { color: c.far, amp: 300, shift: 37, scale: 0.75, lift: 140 },
    { color: c.mid, amp: 360, shift: 13, scale: 0.9, lift: 70 },
    { color: c.near, amp: 420, shift: 0, scale: 1, lift: 0 },
  ]);
  if (sil.alpine) s += `<path d="${ridge(sil.values, -10, W + 10, base, 420)}" fill="#fbf7ee" clip-path="url(#snow)"/>`;
  s += `<rect x="0" y="${base}" width="${W}" height="${H - base}" fill="${c.near}"/>`;
  if (sil.coastal) s += waves(base + 20, c.paper, 0.35, 5);
  // Straße + Radfahrer im Vordergrund
  s += `<path d="M-20,${base + 150} C200,${base + 90} 420,${base + 170} ${W + 20},${base + 110}" stroke="${c.paper}" stroke-width="10" fill="none" stroke-dasharray="40 26" opacity="0.7"/>`;
  s += cyclist(150, base + 112, 1.25, c.paper, { tilt: -4 });
  s += `<rect width="${W}" height="${H}" fill="url(#dots)"/>`;
  // Rahmen + Schrift
  s += `<rect x="26" y="26" width="${W - 52}" height="${H - 52}" fill="none" stroke="${c.ink}" stroke-width="4"/>
    <rect x="38" y="38" width="${W - 76}" height="${H - 76}" fill="none" stroke="${c.ink}" stroke-width="1.5"/>`;
  s += textBlock(o.kicker || 'ROADBOOK', W / 2, 120, { size: 26, spacing: 12, family: 'Georgia, serif', fill: c.accent, weight: 700 });
  s += titleLines(o.title, W / 2, 200, { maxChars: 16, size: 74, family: 'Georgia, "Times New Roman", serif', fill: c.ink, weight: 700, upper: true });
  if (o.subtitle) s += textBlock(o.subtitle, W / 2, 360, { size: 26, family: 'Georgia, serif', fill: c.ink, italic: true });
  s += `<rect x="38" y="${H - 170}" width="${W - 76}" height="92" fill="${c.accent}"/>`;
  // Schriftgröße so wählen, dass die Zeile in das Band passt (grob geschätzte Zeichenbreite)
  const statLine = (o.stats || []).join(' · ').toUpperCase();
  const statSize = Math.min(28, Math.floor((W - 140) / (statLine.length * 0.78)));
  s += textBlock(statLine, W / 2, H - 112, { size: statSize, spacing: 2, family: 'Georgia, serif', fill: c.paper, weight: 700 });
  return s;
}

function sketchCover(o, sil, rnd) {
  const ink = '#2b2b2b';
  const marker = pick(['#ffd84d', '#ff8fc7', '#8fe3ff', '#b6f28c'], rnd);
  const base = 860;
  const amp = 440;
  let s = `<defs>
    <clipPath id="under"><path d="${ridge(sil.values, 60, W - 60, base, amp)}"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="#fbfaf5"/>`;
  // Papierlinien
  for (let y = 120; y < H; y += 44) s += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="#9ec5e8" stroke-width="1" opacity="0.35"/>`;
  s += `<line x1="90" x2="90" y1="0" y2="${H}" stroke="#e88" stroke-width="1.5" opacity="0.5"/>`;
  // Schraffur unter dem Profil
  let hatch = '';
  for (let x = -amp; x < W + amp; x += 14) hatch += `<line x1="${x}" y1="${base}" x2="${x + amp}" y2="${base - amp}" stroke="${ink}" stroke-width="1" opacity="0.35"/>`;
  s += `<g clip-path="url(#under)">${hatch}</g>`;
  // Profil mehrfach leicht zittrig nachgezogen
  for (let k = 0; k < 3; k++) {
    const jit = sil.values.map((v) => v + (rnd() - 0.5) * 0.012);
    s += `<path d="${line(jit, 60, W - 60, base + (rnd() - 0.5) * 4, amp)}" fill="none" stroke="${ink}" stroke-width="${2.6 - k * 0.6}" opacity="${0.85 - k * 0.2}" stroke-linejoin="round"/>`;
  }
  s += `<line x1="50" x2="${W - 50}" y1="${base + 2}" y2="${base - 3}" stroke="${ink}" stroke-width="2"/>`;
  if (sil.coastal) s += waves(base + 30, '#4a7fb5', 0.7, 3, true);
  // höchster Punkt beschriftet (echter Wert)
  const top = sil.values.indexOf(Math.max(...sil.values));
  const tx = 60 + (top / (sil.values.length - 1)) * (W - 120);
  const ty = base - amp * sil.values[top];
  // Pfeil und Beschriftung zeigen nach links, wenn der Gipfel weit rechts liegt (sonst ragt der Text raus)
  const d = tx > W * 0.6 ? -1 : 1;
  s += `<path d="M${tx + d * 70},${ty - 90} Q${tx + d * 30},${ty - 70} ${tx + d * 6},${ty - 14}" fill="none" stroke="${ink}" stroke-width="2"/>
    <path d="M${tx + d * 6},${ty - 14} l${d * 2},-16 M${tx + d * 6},${ty - 14} l${d * 14},-8" stroke="${ink}" stroke-width="2"/>`;
  s += textBlock(`${sil.maxEle.toLocaleString('de-DE')} m`, tx + d * 80, ty - 96, { size: 30, family: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive', fill: ink, anchor: d > 0 ? 'start' : 'end' });
  s += cyclist(W - 300, base + 175, 1.5, ink, { tilt: 0, sketch: true, rnd });
  // Titel mit Textmarker
  s += `<rect x="110" y="208" width="${W - 220}" height="70" fill="${marker}" opacity="0.55" transform="rotate(-1.5 ${W / 2} 240)"/>`;
  s += textBlock(o.kicker || 'Roadbook', 120, 150, { size: 34, family: '"Segoe Print", "Bradley Hand", cursive', fill: '#c0392b', anchor: 'start' });
  s += titleLines(o.title, 120, 230, { maxChars: 20, size: 60, family: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive', fill: ink, weight: 700, anchor: 'start' });
  if (o.subtitle) s += textBlock(o.subtitle, 120, 400, { size: 26, family: '"Segoe Print", "Bradley Hand", cursive', fill: '#555', anchor: 'start' });
  (o.stats || []).forEach((t, i) => {
    s += textBlock(`✎ ${t}`, 120, H - 170 + i * 44, { size: 30, family: '"Segoe Print", "Bradley Hand", cursive', fill: ink, anchor: 'start' });
  });
  return s;
}

function modernCover(o, sil, rnd) {
  const skies = [['#ff5f6d', '#ffc371'], ['#2b5876', '#4e4376'], ['#00c6ff', '#0072ff'], ['#e6007e', '#2b1055'], ['#11998e', '#38ef7d']];
  const [a, b] = pick(skies, rnd);
  const base = 980;
  const amp = 520;
  let s = `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <circle cx="${600 + (rnd() - 0.5) * 200}" cy="380" r="120" fill="#fff" opacity="0.18"/>`;
  s += mountainLayers(sil, rnd, base, [
    { color: '#ffffff', opacity: 0.18, amp: amp * 0.8, shift: 41, scale: 0.8, lift: 160 },
    { color: '#ffffff', opacity: 0.28, amp: amp * 0.9, shift: 17, scale: 0.92, lift: 80 },
    { color: '#111318', amp, shift: 0, scale: 1, lift: 0 },
  ]);
  if (sil.coastal) s += waves(base + 10, '#ffffff', 0.25, 4);
  s += `<rect x="0" y="${base}" width="${W}" height="${H - base}" fill="#111318"/>`;
  // Radfahrer auf dem Grat (an der Stelle 30 % der Strecke)
  const i = Math.floor(sil.values.length * 0.3);
  const cx = (i / (sil.values.length - 1)) * W;
  const cy = base - amp * sil.values[i] - 2;
  const slope = (sil.values[Math.min(i + 3, sil.values.length - 1)] - sil.values[Math.max(i - 3, 0)]) * amp / ((6 / sil.values.length) * W);
  s += cyclist(cx - 50, cy - 26, 0.6, '#ffffff', { tilt: -Math.atan(slope) * 180 / Math.PI, fillBody: true });
  // große Zahl
  if (o.bigNumber) {
    s += textBlock(o.bigNumber.value, 60, 300, { size: 200, family: 'system-ui, "Segoe UI", sans-serif', fill: '#fff', weight: 900, anchor: 'start' });
    s += textBlock(o.bigNumber.unit, 66, 360, { size: 40, family: 'system-ui, "Segoe UI", sans-serif', fill: '#fff', weight: 600, anchor: 'start', spacing: 6 });
  }
  s += textBlock((o.kicker || 'ROADBOOK').toUpperCase(), 60, 110, { size: 24, spacing: 10, family: 'system-ui, sans-serif', fill: '#fff', weight: 700, anchor: 'start' });
  s += titleLines(o.title, 60, H - 150, { maxChars: 22, size: 54, family: 'system-ui, "Segoe UI", sans-serif', fill: '#fff', weight: 800, anchor: 'start', upward: true });
  if (o.subtitle) s += textBlock(o.subtitle, 60, H - 95, { size: 24, family: 'system-ui, sans-serif', fill: '#ffffffcc', anchor: 'start' });
  s += textBlock((o.stats || []).join(' · '), 60, H - 50, { size: 24, family: 'system-ui, sans-serif', fill: '#fff', weight: 700, anchor: 'start' });
  return s;
}

function topoCover(o, sil, rnd) {
  const paper = '#eef0e4';
  const ink = pick(['#7a4b25', '#3b5d4a', '#4a4a7a'], rnd);
  let s = `<rect width="${W}" height="${H}" fill="${paper}"/>`;
  for (let x = 0; x <= W; x += 70) s += `<line x1="${x}" x2="${x}" y1="0" y2="${H}" stroke="${ink}" stroke-width="0.6" opacity="0.15"/>`;
  for (let y = 0; y <= H; y += 70) s += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="${ink}" stroke-width="0.6" opacity="0.15"/>`;
  // Höhenlinien-Stapel: das echte Profil, von hinten nach vorn mehrfach versetzt
  const rows = 22;
  for (let k = 0; k < rows; k++) {
    const yBase = 430 + k * 26;
    const amp = 260 * (0.45 + 0.55 * Math.sin((k / rows) * Math.PI));
    const vals = sil.values.map((v, i) => v * (0.85 + 0.15 * Math.sin(i / 9 + k)));
    s += `<path d="${ridge(vals, 70, W - 70, yBase, amp)}" fill="${paper}" stroke="${ink}" stroke-width="${k % 5 === 0 ? 2.4 : 1.1}"/>`;
  }
  if (sil.coastal) s += waves(1040, ink, 0.5, 4, true);
  // Kompass
  s += `<g transform="translate(${W - 130},150)" stroke="${ink}" fill="none" stroke-width="2">
    <circle r="56"/><circle r="44" stroke-dasharray="3 5"/>
    <path d="M0,-70 L12,0 L0,70 L-12,0 Z" fill="${ink}" fill-opacity="0.15"/><path d="M0,-70 L12,0 L-12,0 Z" fill="${ink}"/>
    <text y="-80" text-anchor="middle" font-family="Bahnschrift, Arial Narrow, sans-serif" font-size="22" fill="${ink}" stroke="none">N</text></g>`;
  // Legende wie auf einer Karte
  s += `<rect x="60" y="${H - 300}" width="${W - 120}" height="230" fill="${paper}" stroke="${ink}" stroke-width="3"/>`;
  s += textBlock((o.kicker || 'ROADBOOK').toUpperCase(), 90, H - 255, { size: 22, spacing: 8, family: 'Bahnschrift, "Arial Narrow", sans-serif', fill: ink, anchor: 'start', weight: 700 });
  s += titleLines(o.title, 90, H - 205, { maxChars: 24, size: 46, family: 'Bahnschrift, "Arial Narrow", sans-serif', fill: '#222', weight: 700, anchor: 'start' });
  if (o.subtitle) s += textBlock(o.subtitle, 90, H - 120, { size: 22, family: 'Bahnschrift, sans-serif', fill: '#333', anchor: 'start' });
  s += textBlock((o.stats || []).join('  |  '), 90, H - 88, { size: 22, family: 'Bahnschrift, sans-serif', fill: ink, anchor: 'start', weight: 700 });
  s += `<g transform="translate(${W - 170},${H - 222})">${cyclist(0, 0, 0.55, ink, {})}</g>`; // oben rechts im Kasten, frei vom Titel
  // Höhenangaben (echt)
  // oben links, frei von den Höhenlinien
  s += textBlock('HÖHENLAGE', 70, 140, { size: 18, spacing: 6, family: 'Bahnschrift, sans-serif', fill: ink, anchor: 'start', weight: 700 });
  s += textBlock(`${sil.minEle.toLocaleString('de-DE')} – ${sil.maxEle.toLocaleString('de-DE')} m`, 70, 176, { size: 28, family: 'Bahnschrift, sans-serif', fill: ink, anchor: 'start' });
  return s;
}

// ---------- Vorschaubild für die Ordnerliste ----------
// { name, silhouette, seed } → kleines SVG (160 × 100)
export function thumbSvg({ name, silhouette, seed }) {
  const rnd = seededRandom(`${seed}|thumb`);
  const sil = silhouette || genericSilhouette(rnd);
  const theme = themeFromName(name) || (sil.coastal ? 'sea' : sil.alpine ? 'alps' : null);
  const w = 160;
  const h = 100;
  const looks = {
    training: { sky: ['#ff512f', '#f09819'], hill: '#3a1c1c' },
    sea: { sky: ['#56ccf2', '#ffe29f'], hill: '#3d6b4f' },
    alps: { sky: ['#8ec5fc', '#e0c3fc'], hill: '#2f3e55' },
    classic: { sky: ['#f3e6c8', '#e9c98a'], hill: '#5b3a29' },
  };
  const fallback = pick([
    { sky: ['#e6007e', '#ffb199'], hill: '#1d1d1f' },
    { sky: ['#11998e', '#a8e063'], hill: '#16302b' },
    { sky: ['#4e54c8', '#8f94fb'], hill: '#1c1f3a' },
  ], rnd);
  const look = looks[theme] || fallback;
  const id = `thumb${++thumbCounter}`; // eindeutig, auch wenn dasselbe Bild zweimal auf der Seite ist
  const base = theme === 'sea' ? 80 : 92;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" class="folder-thumb" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${look.sky[0]}"/><stop offset="1" stop-color="${look.sky[1]}"/></linearGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#${id})"/>`;
  if (theme === 'sea' || theme === 'classic') s += `<circle cx="118" cy="30" r="16" fill="#fff6c9" opacity="0.9"/>`;
  s += `<path d="${ridge(sil.values.map((v, i) => sil.values[(i + 20) % sil.values.length] * 0.8), 0, w, base - 6, 46)}" fill="${look.hill}" opacity="0.35"/>`;
  s += `<path d="${ridge(sil.values, 0, w, base, 56)}" fill="${look.hill}"/>`;
  if (theme === 'alps' || sil.alpine) {
    s += `<clipPath id="${id}s"><rect width="${w}" height="${base - 56 * 0.7}"/></clipPath><path d="${ridge(sil.values, 0, w, base, 56)}" fill="#fff" clip-path="url(#${id}s)"/>`;
  }
  s += `<rect y="${base}" width="${w}" height="${h - base}" fill="${theme === 'sea' ? '#2d7fb8' : look.hill}"/>`;
  if (theme === 'sea') s += `<path d="M0,${base + 8} q10,-5 20,0 t20,0 t20,0 t20,0 t20,0 t20,0 t20,0 t20,0" stroke="#fff" stroke-width="1.5" fill="none" opacity="0.7"/>`;
  if (theme === 'training') {
    // Stoppuhr + Tempo-Striche: hier wird hart trainiert
    s += `<g transform="translate(24,26)" stroke="#fff" stroke-width="3" fill="none"><circle r="13"/><path d="M0,-13 v-5 M-4,-19 h8 M0,0 L6,-7"/></g>
      <g stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity="0.85"><path d="M52,18 h26 M58,27 h30 M52,36 h22"/></g>`;
  }
  s += cyclist(theme === 'training' ? 98 : 22, base - 4 - 56 * sil.values[theme === 'training' ? 100 : 22], 0.22, theme === 'classic' ? '#5b3a29' : '#ffffff', { fillBody: true });
  s += '</svg>';
  return s;
}

let thumbCounter = 0;

// ---------- Bausteine ----------

function genericSilhouette(rnd) {
  // Nur Deko, wenn (noch) keine Route vorhanden ist – keine Daten, keine Zahlen
  const values = [];
  let v = 0.3;
  for (let i = 0; i < 160; i++) { v = Math.min(1, Math.max(0.05, v + (rnd() - 0.5) * 0.08)); values.push(v); }
  return { values, minEle: 0, maxEle: 0, coastal: false, alpine: false };
}

function ridge(values, x0, x1, base, amp) {
  const n = values.length;
  const pts = values.map((v, i) => `L${(x0 + (i / (n - 1)) * (x1 - x0)).toFixed(1)},${(base - v * amp).toFixed(1)}`);
  return `M${x0},${base} ${pts.join(' ')} L${x1},${base} Z`;
}

function line(values, x0, x1, base, amp) {
  const n = values.length;
  return values.map((v, i) => `${i ? 'L' : 'M'}${(x0 + (i / (n - 1)) * (x1 - x0)).toFixed(1)},${(base - v * amp).toFixed(1)}`).join(' ');
}

function mountainLayers(sil, rnd, base, layers) {
  const n = sil.values.length;
  return layers.map((l) => {
    const vals = sil.values.map((_, i) => sil.values[(i + l.shift) % n] * l.scale);
    return `<path d="${ridge(vals, -10, W + 10, base - l.lift * 0.3, l.amp)}" fill="${l.color}" opacity="${l.opacity ?? 1}"/>`;
  }).join('');
}

function snowClip(sil, base, amp) {
  return `<clipPath id="snow"><rect x="0" y="0" width="${W}" height="${base - amp * 0.78}"/></clipPath>`;
}

function waves(y, color, opacity, count, thin) {
  let s = '';
  for (let k = 0; k < count; k++) {
    let d = `M-20,${y + k * 26}`;
    for (let x = -20; x < W + 40; x += 60) d += ` q15,-10 30,0 t30,0`;
    s += `<path d="${d}" stroke="${color}" stroke-width="${thin ? 2 : 4}" fill="none" opacity="${opacity}"/>`;
  }
  return s;
}

// Rennradfahrer (Seitenansicht). (x, y) = Mitte Hinterrad. options: tilt (Grad), fillBody, sketch
function cyclist(x, y, scale, color, { tilt = 0, fillBody = false, sketch = false, rnd = Math.random } = {}) {
  const frame = 'M0,0 L40,0 L30,-46 Z M40,0 L88,-48 M30,-46 L88,-48 M88,-48 L104,0 M22,-52 L38,-52 M88,-48 L96,-54 Q104,-54 101,-44';
  const body = 'M30,-56 L72,-82 M72,-82 L84,-66 L97,-54 M30,-56 L52,-30 L44,4 M30,-56 L42,-22 L36,-6';
  const draws = sketch ? 2 : 1;
  let g = '';
  for (let k = 0; k < draws; k++) {
    const jx = sketch ? (rnd() - 0.5) * 2 : 0;
    const jy = sketch ? (rnd() - 0.5) * 2 : 0;
    g += `<g transform="translate(${jx},${jy})" stroke="${color}" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="${sketch ? 0.8 : 1}">
      <circle cx="0" cy="0" r="26" stroke-width="${fillBody ? 6 : 4}"/><circle cx="104" cy="0" r="26" stroke-width="${fillBody ? 6 : 4}"/>
      <path d="${frame}" stroke-width="5"/>
      <path d="${body}" stroke-width="${fillBody ? 11 : 8}"/>
      <circle cx="82" cy="-96" r="10" fill="${color}" stroke-width="2"/>
    </g>`;
  }
  return `<g transform="translate(${x},${y}) rotate(${tilt}) scale(${scale})">${g}</g>`;
}

function pick(list, rnd) {
  return list[Math.floor(rnd() * list.length) % list.length];
}

function esc(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function textBlock(content, x, y, { size, family, fill, weight = 400, anchor = 'middle', spacing = 0, italic = false }) {
  return `<text x="${x}" y="${y}" font-size="${size}" font-family='${family}' fill="${fill}" font-weight="${weight}" text-anchor="${anchor}" letter-spacing="${spacing}"${italic ? ' font-style="italic"' : ''}>${esc(content)}</text>`;
}

// Titel auf mehrere Zeilen verteilen; Schrift wird bei langen Titeln kleiner
function titleLines(title, x, y, { maxChars, size, upper = false, upward = false, ...rest }) {
  const words = String(upper ? title.toUpperCase() : title).split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxChars && current) { lines.push(current); current = word; } else { current = `${current} ${word}`.trim(); }
  }
  if (current) lines.push(current);
  const shown = lines.slice(0, 4);
  const fontSize = shown.length > 2 ? size * 0.78 : size;
  const lineH = fontSize * 1.12;
  const startY = upward ? y - (shown.length - 1) * lineH : y + fontSize * 0.8;
  return shown.map((l, i) => textBlock(l, x, startY + i * lineH, { size: fontSize, ...rest })).join('');
}
