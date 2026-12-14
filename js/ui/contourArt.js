// Bilder für das Anstiege-Verzeichnis und das Poster (SVG als Text).
// Die Bergform ist IMMER das echte Höhenprofil der Auffahrt (aus data/anstiege.json);
// die „Höhenlinien“ sind verkleinerte Kopien dieses Profils – reine Gestaltung, keine zusätzlichen Zahlen.

const r1 = (x) => Math.round(x * 10) / 10;

function esc(text) {
  return String(text ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

// Profil auf höchstens maxPoints Punkte ausdünnen (für kleine Bilder reicht das)
function thin(profile, maxPoints) {
  if (profile.length <= maxPoints) return profile;
  const step = (profile.length - 1) / (maxPoints - 1);
  return Array.from({ length: maxPoints }, (_, i) => profile[Math.round(i * step)]);
}

// Bergbild mit Höhenlinien.
// climb.profile: [{ d, ele }], opts: { width, height, layers, heightShare (0–1, Anteil der Bildhöhe),
//   stroke, fill, fillOpacity, lineWidth, faded }
export function contourMountainSvg(climb, opts = {}) {
  const w = opts.width ?? 120;
  const h = opts.height ?? 70;
  const layers = opts.layers ?? 6;
  const stroke = opts.stroke ?? '#172a45';
  const fill = opts.fill ?? stroke;
  const lineWidth = opts.lineWidth ?? 1.4;
  const share = Math.max(0.15, Math.min(1, opts.heightShare ?? 1));
  const pts = thin(climb.profile, 80);
  const total = pts[pts.length - 1].d || 1;
  const minEle = Math.min(...pts.map((p) => p.ele));
  const maxEle = Math.max(...pts.map((p) => p.ele));
  const span = Math.max(1, maxEle - minEle);
  const pad = 3;
  const base = h - pad;
  const usable = (h - 2 * pad) * share;

  const pathFor = (factor) => pts
    .map((p, i) => `${i ? 'L' : 'M'}${r1(pad + (p.d / total) * (w - 2 * pad))},${r1(base - ((p.ele - minEle) / span) * usable * factor)}`)
    .join('');

  const ridge = pathFor(1);
  const area = `${ridge}L${w - pad},${base}L${pad},${base}Z`;
  let lines = '';
  for (let k = 1; k < layers; k++) {
    const f = 1 - k / layers;
    lines += `<path d="${pathFor(f)}" fill="none" stroke="${stroke}" stroke-width="${r1(lineWidth * 0.7)}" stroke-opacity="${r1(0.25 + 0.5 * f)}" stroke-linejoin="round"/>`;
  }
  return `<svg class="contour-mountain" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none" aria-hidden="true">`
    + `<path d="${area}" fill="${fill}" fill-opacity="${opts.fillOpacity ?? 0.08}"/>`
    + lines
    + `<path d="${ridge}" fill="none" stroke="${stroke}" stroke-width="${lineWidth}" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<line x1="${pad}" y1="${base}" x2="${w - pad}" y2="${base}" stroke="${stroke}" stroke-width="${r1(lineWidth * 0.6)}" stroke-opacity="0.5"/>`
    + '</svg>';
}

// Kammlinien-Bild für das Poster: alle Profile übereinander, hinten oben, vorne unten
// (jede Zeile verdeckt die dahinterliegenden). Breite je Profil ~ echte Länge, Höhe ~ echte Höhenmeter.
// opts: { width, height, stroke, background, lineWidth }
export function ridgelineSvg(climbs, opts = {}) {
  const w = opts.width ?? 1000;
  const h = opts.height ?? 420;
  // stroke: Farbe oder Funktion (climb) → Farbe (z. B. geschaffte grün)
  const strokeOf = typeof opts.stroke === 'function' ? opts.stroke : () => opts.stroke ?? '#ffffff';
  const bg = opts.background ?? '#172a45';
  const lw = opts.lineWidth ?? 1.6;
  // Mehr als ~30 Linien werden unruhig: dann nur die ersten 30 der (sortierten) Auswahl
  const list = climbs.slice(0, opts.maxRows ?? 30);
  if (list.length === 0) return '';
  const maxLen = Math.max(...list.map((c) => c.lengthM));
  const maxGain = Math.max(...list.map((c) => c.gainM));
  const rows = list.length;
  const peakH = h * (rows <= 3 ? 0.6 : 0.34);
  const rowGap = rows > 1 ? (h - peakH - 6) / (rows - 1) : 0;
  let out = '';
  list.forEach((c, i) => {
    const pts = thin(c.profile, 120);
    const total = pts[pts.length - 1].d || 1;
    const minEle = pts[0].ele;
    const span = Math.max(1, Math.max(...pts.map((p) => p.ele)) - minEle);
    const widthShare = 0.45 + 0.5 * (c.lengthM / maxLen);
    const cw = w * widthShare;
    // leicht links/rechts versetzt, damit das Bild lebendig wirkt (rein gestalterisch)
    const x0 = (w - cw) * (0.5 + 0.32 * Math.sin(i * 2.4));
    const baseY = h - (rows - 1 - i) * rowGap - 2;
    const ph = peakH * (0.3 + 0.7 * (c.gainM / maxGain));
    const line = pts
      .map((p, k) => `${k ? 'L' : 'M'}${r1(x0 + (p.d / total) * cw)},${r1(baseY - (Math.max(0, p.ele - minEle) / span) * ph)}`)
      .join('');
    out += `<path d="M0,${r1(baseY)}L${r1(x0)},${r1(baseY)}${line.replace(/^M/, 'L')}L${w},${r1(baseY)}L${w},${h}L0,${h}Z" fill="${bg}" stroke="none"/>`;
    out += `<path d="M0,${r1(baseY)}L${r1(x0)},${r1(baseY)}${line.replace(/^M/, 'L')}L${w},${r1(baseY)}" fill="none" stroke="${strokeOf(c)}" stroke-width="${lw}" stroke-linejoin="round" stroke-opacity="${r1(0.45 + 0.55 * (i / Math.max(1, rows - 1)))}"/>`;
  });
  return `<svg class="ridgeline" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${out}</svg>`;
}

// Medaille für ein Abzeichen (Sechseck). b: Ergebnis aus evaluateBadges; opts: { size, dark }
export function badgeSvg(b, opts = {}) {
  const s = opts.size ?? 64;
  const earned = b.tier >= 0;
  const ring = earned ? b.color : '#c9c3b6';
  const inner = earned ? '#172a45' : '#ece7dc';
  const text = earned ? '#ffffff' : '#9a9384';
  const number = earned ? b.reached : b.tiers[0];
  // runde Tausender kurz (25k), krumme Zahlen ausgeschrieben (8849 = Everest)
  const numText = number >= 1000 && number % 1000 === 0 ? `${number / 1000}k` : String(number);
  const hex = (r) => Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return `${r1(50 + r * Math.cos(a))},${r1(50 + r * Math.sin(a))}`;
  }).join(' ');
  return `<svg class="badge-medal${earned ? ' earned' : ''}" viewBox="0 0 100 100" width="${s}" height="${s}" aria-hidden="true">`
    + `<polygon points="${hex(48)}" fill="${ring}"/>`
    + `<polygon points="${hex(40)}" fill="${inner}"/>`
    + (earned ? `<polygon points="${hex(36)}" fill="none" stroke="${ring}" stroke-width="1.2" stroke-opacity="0.8"/>` : '')
    + `<text x="50" y="44" text-anchor="middle" font-size="12" font-weight="700" letter-spacing="0.5" fill="${text}" font-family="Segoe UI, system-ui, sans-serif">${esc(b.short)}</text>`
    + `<text x="50" y="70" text-anchor="middle" font-size="${numText.length > 3 ? 20 : 26}" font-weight="800" fill="${earned ? ring : text}" font-family="Segoe UI, system-ui, sans-serif">${esc(numText)}</text>`
    + '</svg>';
}

// Kleine Länderflagge als SVG (Windows zeigt Flaggen-Emojis nur als Buchstaben an)
const FLAGS = {
  DEU: ['h', '#000000', '#dd0000', '#ffce00'],
  AUT: ['h', '#ed2939', '#ffffff', '#ed2939'],
  ITA: ['v', '#009246', '#ffffff', '#ce2b37'],
  FRA: ['v', '#0055a4', '#ffffff', '#ef4135'],
  SVN: ['h', '#ffffff', '#0055a4', '#ef3340'],
  LIE: ['h', '#002b7f', '#ce1126'],
  AND: ['v', '#10069f', '#fedd00', '#d50032'],
  ESP: ['h', '#aa151b', '#f1bf00', '#f1bf00', '#aa151b'], // gelber Mittelstreifen doppelt so breit
  PRT: ['v', '#046a38', '#046a38', '#da291c', '#da291c', '#da291c'], // grün 2/5, rot 3/5
  BEL: ['v', '#000000', '#fdda24', '#ef3340'],
  ROU: ['v', '#002b7f', '#fcd116', '#ce1126'],
};
export function flagSvg(code, height = 11) {
  const w = Math.round(height * 1.5);
  const frame = `<svg class="flag-svg" viewBox="0 0 30 20" width="${w}" height="${height}" aria-hidden="true">`;
  if (code === 'CHE') {
    return `<svg class="flag-svg" viewBox="0 0 20 20" width="${height}" height="${height}" aria-hidden="true"><rect width="20" height="20" fill="#d52b1e"/><path d="M8 4h4v4h4v4h-4v4H8v-4H4V8h4z" fill="#fff"/></svg>`;
  }
  // Kreuzflaggen vereinfacht gezeichnet
  if (code === 'NOR') {
    return `${frame}<rect width="30" height="20" fill="#ba0c2f"/><path d="M8 0h6v20H8zM0 7h30v6H0z" fill="#fff"/><path d="M9.5 0h3v20h-3zM0 8.5h30v3H0z" fill="#00205b"/></svg>`;
  }
  if (code === 'GBR') {
    return `${frame}<rect width="30" height="20" fill="#012169"/><path d="M0 0l30 20M30 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0l30 20M30 0L0 20" stroke="#c8102e" stroke-width="1.5"/><path d="M12 0h6v20h-6zM0 7h30v6H0z" fill="#fff"/><path d="M13.5 0h3v20h-3zM0 8.5h30v3H0z" fill="#c8102e"/></svg>`;
  }
  const f = FLAGS[code];
  if (!f) return '';
  const [dir, ...colors] = f;
  const n = colors.length;
  const stripes = colors.map((c, i) => (dir === 'h'
    ? `<rect x="0" y="${(20 / n) * i}" width="30" height="${20 / n + 0.2}" fill="${c}"/>`
    : `<rect x="${(30 / n) * i}" y="0" width="${30 / n + 0.2}" height="20" fill="${c}"/>`)).join('');
  return `${frame}${stripes}<rect width="30" height="20" fill="none" stroke="rgba(0,0,0,0.25)" stroke-width="1"/></svg>`;
}

// Häkchen-Symbol (geschafft) als SVG
export function checkSvg(color, size = 22) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${color}"/><path d="M6.5 12.5l3.6 3.6 7.4-8" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
