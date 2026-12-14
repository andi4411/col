// Etappenprofil im Stil eines gedruckten Roadbooks (Tour de France / Giro).
// - ganzes Höhenprofil der Route (echte, geglättete Höhen) mit „gedruckter“ 3D-Kante
// - Anstiege kilometerweise in den Steigungsfarben aus settings.js (GRADIENT_COLORS)
// - Kategorie-Abzeichen (Wappen) mit Name und Passhöhe über jedem Gipfel
// - Maus/Finger auf dem Profil zeigt km + Höhe und meldet den Punkt (z. B. für die Karte)
// Ohne zusätzliche Bibliothek (reines SVG).

import { GRADIENT_COLORS } from '../settings.js';
import { climbName } from './climbList.js';

const NS = 'http://www.w3.org/2000/svg';
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Aussehen des Profils (Design „Tappa“ – modernes Giro-Roadbook in Blau und warmem Weiß):
// flache Fläche, dunkelblaues Kilometer-Band, eckige Abzeichen, Gipfelnamen in Großbuchstaben
export const PROFILE_STYLE = {
  base: '#dfe6ef',        // Fläche außerhalb der Anstiege (helles Blaugrau)
  baseSide: '#b9c7d8',    // 3D-Kante dieser Fläche (nur wenn extrude gesetzt)
  sideShade: 0.22,        // so viel dunkler ist die 3D-Kante der farbigen Kilometer
  line: '#172a45',
  grid: '#e6e1d6',
  axis: '#172a45',
  text: '#172a45',
  muted: '#6b7a90',
  kmDivider: '#fbf8f1',
  leader: '#8a97aa',
  leaderDash: '0',        // Linie vom Gipfel zum Namen: durchgezogen
  extrude: null,          // 3D-Kante, z. B. { dx: 9, dy: -9 }; null = flach
  font: '"Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif',
  lineWidth: 1.6,
  gridDash: '1 4',
  badge: 'square',        // Form des Kategorie-Abzeichens: shield | square | circle
  badgeStroke: '#172a45',
  badgeFill: null,        // eine Farbe für alle Abzeichen; null = Kategorie-Farbe
  nameItalic: false,
  nameUpper: true,
  nameWeight: 600,
  axisBand: '#172a45',    // Farbe des Kilometer-Bands unter dem Profil (weiße Zahlen); null = einfache Achse
  cursor: '#2a5590',
};
const S = PROFILE_STYLE;

// Steigung → Farbe (gleiche Regel wie überall in der App)
export function gradientColor(percent) {
  return GRADIENT_COLORS.find((g) => percent >= g.fromPercent).color;
}

export function categoryShort(category) {
  if (category.id === 'HC') return 'HC';
  if (category.id === 'none') return '–';
  return category.id;
}

// container: HTML-Element; profile: [{ dist, ele }] (geglättet); climbs: Anstiege der Route
// onHover(point | null): optional; options: { startName } für „Start · …“ / „Ziel · …“
export function renderElevationProfile(container, profile, climbs, onHover, options = {}) {
  container.innerHTML = '';
  if (!profile || profile.length < 2) return;

  // Breite = echte Breite des Platzes → Schrift bleibt überall gleich groß (mind. 680, sonst seitlich wischen)
  const W = Math.max(680, Math.round(container.clientWidth || 900));
  const LEVEL_H = 70;
  const total = profile[profile.length - 1].dist;
  const ridden = climbs.filter((c) => !c.missing);
  const ex = S.extrude || { dx: 0, dy: 0 };
  const mLeft = 56;
  const mRight = 18;
  const plotW = W - mLeft - mRight - ex.dx;

  // Gipfel-Beschriftungen: überlappende eine Etage höher (höchstens 3 Etagen)
  const labels = [];
  for (const climb of [...ridden].sort((a, b) => a.endDistM - b.endDistM)) {
    const sx = mLeft + (climb.endDistM / total) * plotW;
    const name = climbName(climb);
    const width = Math.max(60, name.length * (S.nameUpper ? 8.6 : 7.6));
    const bx = Math.min(Math.max(sx, mLeft + width / 2), W - mRight - width / 2);
    let level = 0;
    while (level < 2 && labels.some((p) => p.level === level && Math.abs(p.bx - bx) < (p.width + width) / 2 + 6)) level++;
    labels.push({ climb, name, bx, level });
  }
  const levels = labels.length ? Math.max(...labels.map((l) => l.level)) + 1 : 0;

  const plotHeight = Math.round(Math.min(300, Math.max(190, W * 0.24)));
  const m = { top: levels * LEVEL_H + 22, bottom: 52 };
  const H = plotHeight + m.top + m.bottom;
  const baseY = H - m.bottom;
  const plotH = plotHeight + ex.dy;

  const samples = sample(profile, 0, total, Math.max(25, total / 1400));
  const eles = samples.map((p) => p.ele);
  const minEle = Math.floor((Math.min(...eles) - 60) / 100) * 100;
  const maxEle = Math.ceil((Math.max(...eles) + 20) / 100) * 100;
  const range = Math.max(maxEle - minEle, 200);
  const x = (d) => mLeft + (d / total) * plotW;
  const y = (e) => baseY - ((e - minEle) / range) * plotH;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${W} ${H}`, width: W, class: 'profile-svg', role: 'img', 'aria-label': 'Etappenprofil der Route',
  });
  svg.style.fontFamily = S.font;

  // Höhenraster
  const eleStep = niceStep(range, 5);
  for (let e = minEle; e <= maxEle; e += eleStep) {
    svg.append(svgEl('line', { x1: mLeft, x2: W - mRight, y1: y(e), y2: y(e), stroke: S.grid, 'stroke-dasharray': S.gridDash || '' }));
    svg.append(txt(mLeft - 8, y(e) + 4, nf0.format(e), { fill: S.muted, size: 12, anchor: 'end' }));
  }
  svg.append(txt(mLeft - 8, y(maxEle) - 12, 'm', { fill: S.muted, size: 12, anchor: 'end' }));

  // Flächenstücke: neutral außerhalb der Anstiege, je Kilometer farbig in den Anstiegen
  const pieces = [];
  let cursor = 0;
  for (const climb of [...ridden].sort((a, b) => a.startDistM - b.startDistM)) {
    if (climb.startDistM > cursor) pieces.push({ from: cursor, to: climb.startDistM, color: S.base, side: S.baseSide });
    for (const seg of climb.kmSegments || []) {
      const color = gradientColor(seg.gradient);
      pieces.push({ from: climb.startDistM + seg.fromM, to: climb.startDistM + seg.toM, color, side: shade(color, S.sideShade), km: true });
    }
    cursor = Math.max(cursor, climb.endDistM);
  }
  if (cursor < total) pieces.push({ from: cursor, to: total, color: S.base, side: S.baseSide });

  const area = (from, to, dx = 0, dy = 0) => {
    const pts = sample(profile, from, to, Math.max(20, (to - from) / 200));
    return `M${(x(from) + dx).toFixed(1)},${(baseY + dy).toFixed(1)} `
      + pts.map((p) => `L${(x(p.dist) + dx).toFixed(1)},${(y(p.ele) + dy).toFixed(1)}`).join(' ')
      + ` L${(x(to) + dx).toFixed(1)},${(baseY + dy).toFixed(1)} Z`;
  };
  if (S.extrude) for (const p of pieces) svg.append(svgEl('path', { d: area(p.from, p.to, ex.dx, ex.dy), fill: p.side }));
  for (const p of pieces) svg.append(svgEl('path', { d: area(p.from, p.to), fill: p.color }));
  for (const p of pieces.filter((q) => q.km)) {
    svg.append(svgEl('line', { x1: x(p.from), x2: x(p.from), y1: baseY, y2: y(eleAt(profile, p.from)), stroke: S.kmDivider, 'stroke-width': 1.2 }));
  }
  svg.append(svgEl('path', {
    d: samples.map((p, i) => `${i ? 'L' : 'M'}${x(p.dist).toFixed(1)},${y(p.ele).toFixed(1)}`).join(' '),
    fill: 'none', stroke: S.line, 'stroke-width': S.lineWidth ?? 2, 'stroke-linejoin': 'round',
  }));

  // Kilometer-Achse: einfache Linie oder dunkles Band mit weißen Zahlen (wie in aktuellen Rundfahrt-Profilen)
  const kmStep = niceStep(total / 1000, Math.max(4, Math.round(W / 110)));
  const band = S.axisBand;
  if (band) svg.append(svgEl('rect', { x: mLeft, y: baseY, width: W - mRight - mLeft, height: 20, fill: band }));
  else svg.append(svgEl('line', { x1: mLeft, x2: W - mRight, y1: baseY, y2: baseY, stroke: S.axis, 'stroke-width': 1.8 }));
  const kmColor = band ? '#ffffff' : S.muted;
  for (let k = 0; k * 1000 <= total; k += kmStep) {
    if (band) {
      if (k > 0) svg.append(svgEl('line', { x1: x(k * 1000), x2: x(k * 1000), y1: baseY, y2: baseY + 5, stroke: '#ffffff', 'stroke-width': 1, opacity: 0.6 }));
    } else {
      svg.append(svgEl('line', { x1: x(k * 1000), x2: x(k * 1000), y1: baseY, y2: baseY + 5, stroke: S.axis, 'stroke-width': 1.3 }));
    }
    const kx = Math.max(x(k * 1000), mLeft + 8);
    if (x(total) - x(k * 1000) > 70) svg.append(txt(kx, baseY + 15, String(k), { fill: kmColor, size: 12, anchor: 'middle', weight: band ? 700 : undefined }));
  }
  svg.append(txt(x(total) - (band ? 4 : 0), baseY + 15, `${nf1.format(total / 1000)} km`, { fill: band ? '#ffffff' : S.text, size: 12, anchor: 'end', weight: 700 }));

  // Start / Ziel (Rundtour: gleicher Ort)
  const place = options.startName ? ` · ${options.startName}` : '';
  svg.append(txt(mLeft, baseY + 41, `Start${place}`, { fill: S.text, size: 13, anchor: 'start', weight: 700 }));
  svg.append(txt(W - mRight, baseY + 41, `Ziel${place}`, { fill: S.text, size: 13, anchor: 'end', weight: 700 }));

  // Gipfel: Name, Höhe, Wappen mit Kategorie, gestrichelte Linie zum Gipfelpunkt
  for (const { climb, name, bx, level } of labels) {
    const sx = x(climb.endDistM);
    const sy = y(climb.topEle);
    const top = m.top - 4 - (level + 1) * LEVEL_H;
    svg.append(svgEl('line', { x1: sx, x2: sx, y1: top + LEVEL_H - 4, y2: sy - 3, stroke: S.leader, 'stroke-width': 1.1, 'stroke-dasharray': S.leaderDash ?? '3 3' }));
    svg.append(svgEl('circle', { cx: sx, cy: sy, r: 3.2, fill: S.line }));
    svg.append(summitLabel(climb, name, bx, top));
  }

  // Maus-Hilfe: senkrechte Linie + km/Höhe
  const cursorLine = svgEl('line', { y1: m.top - 8, y2: baseY, stroke: S.cursor, 'stroke-width': 1.4, visibility: 'hidden' });
  const cursorText = txt(0, m.top + 4, '', { fill: S.text, size: 13, anchor: 'start', weight: 700 });
  cursorText.setAttribute('class', 'cursor-label');
  cursorText.setAttribute('visibility', 'hidden');
  svg.append(cursorLine, cursorText);
  const overlay = svgEl('rect', { x: mLeft, y: m.top - 8, width: plotW + ex.dx, height: baseY - m.top + 8, fill: 'transparent' });
  overlay.addEventListener('pointermove', (event) => {
    const box = svg.getBoundingClientRect();
    const svgX = ((event.clientX - box.left) / box.width) * W;
    const dist = Math.min(total, Math.max(0, ((svgX - mLeft) / plotW) * total));
    const point = nearest(profile, dist);
    cursorLine.setAttribute('x1', x(point.dist));
    cursorLine.setAttribute('x2', x(point.dist));
    cursorLine.setAttribute('visibility', 'visible');
    const rightSide = x(point.dist) > W - 170;
    cursorText.setAttribute('x', x(point.dist) + (rightSide ? -8 : 8));
    cursorText.setAttribute('text-anchor', rightSide ? 'end' : 'start');
    cursorText.textContent = `km ${nf1.format(point.dist / 1000)} · ${nf0.format(point.ele)} m`;
    cursorText.setAttribute('visibility', 'visible');
    onHover?.(point);
  });
  overlay.addEventListener('pointerleave', () => {
    cursorLine.setAttribute('visibility', 'hidden');
    cursorText.setAttribute('visibility', 'hidden');
    onHover?.(null);
  });
  svg.append(overlay);

  container.append(svg);
}

// Name, Passhöhe und Wappen (Block 70 hoch, zentriert auf bx)
function summitLabel(climb, name, bx, top) {
  const g = svgEl('g', { transform: `translate(${bx.toFixed(1)},${top})` });
  g.append(txt(0, 13, S.nameUpper ? name.toUpperCase() : name, {
    fill: S.text, size: S.nameUpper ? 12.5 : 14, anchor: 'middle', italic: S.nameItalic, weight: S.nameWeight,
  }));
  g.append(txt(0, 28, `${nf0.format(climb.topEle)} m`, { fill: S.muted, size: 11, anchor: 'middle' }));
  const badge = svgEl('g', { transform: 'translate(0,34)' });
  badge.append(...badgeParts(climb.category));
  g.append(badge);
  return g;
}

// Kategorie-Abzeichen (Form aus PROFILE_STYLE.badge), Ursprung oben Mitte, etwa 30 × 31
export function badgeParts(category) {
  const short = categoryShort(category);
  const size = short === 'HC' ? 12 : 15;
  // badgeFill: alle Abzeichen in einer Farbe (z. B. dunkelblau) statt in der Kategorie-Farbe
  category = S.badgeFill ? { ...category, color: S.badgeFill, textColor: '#ffffff' } : category;
  let shape;
  if (S.badge === 'square') {
    shape = svgEl('rect', { x: -14, y: 1, width: 28, height: 28, rx: 4, fill: category.color, stroke: S.badgeStroke || 'none', 'stroke-width': 1.2 });
  } else if (S.badge === 'circle') {
    shape = svgEl('circle', { cx: 0, cy: 15, r: 14, fill: category.color, stroke: S.badgeStroke || 'none', 'stroke-width': 1.2 });
  } else {
    shape = svgEl('path', { d: 'M-15,0 H15 V14 Q15,25 0,31 Q-15,25 -15,14 Z', fill: category.color, stroke: S.badgeStroke || S.line, 'stroke-width': 1.4 });
  }
  const label = txt(0, S.badge === 'shield' || !S.badge ? 19 : 20, short, { fill: category.textColor, size, anchor: 'middle', weight: 700 });
  label.style.fontFamily = S.font;
  return [shape, label];
}

// ---------- Helfer ----------

// Gleichmäßige Stützpunkte zwischen from und to (lineare Interpolation, ein Durchlauf)
export function sample(profile, from, to, step) {
  const out = [];
  let i = 1;
  for (let d = from; ; d += step) {
    const dist = Math.min(d, to);
    while (i < profile.length - 1 && profile[i].dist < dist) i++;
    const a = profile[i - 1];
    const b = profile[i];
    const t = b.dist === a.dist ? 0 : Math.min(1, Math.max(0, (dist - a.dist) / (b.dist - a.dist)));
    out.push({ dist, ele: a.ele + (b.ele - a.ele) * t });
    if (dist >= to) break;
  }
  return out;
}

function eleAt(profile, dist) {
  return sample(profile, dist, dist, 1)[0].ele;
}

// "Schöne" Schrittweite für Achsen (1, 2, 5, 10, 20, 50 …)
function niceStep(range, count) {
  const raw = range / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].find((f) => f * power >= raw) * power;
}

function nearest(profile, dist) {
  let lo = 0;
  let hi = profile.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (profile[mid].dist < dist) lo = mid; else hi = mid;
  }
  return dist - profile[lo].dist < profile[hi].dist - dist ? profile[lo] : profile[hi];
}

// Farbe abdunkeln (f = 0 … 1)
export function shade(hex, f) {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * (1 - f)));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function svgEl(name, attrs = {}) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v !== '' && v !== undefined) node.setAttribute(k, v);
  return node;
}

export function txt(x, y, content, { fill, size, anchor, weight, italic }) {
  const node = svgEl('text', {
    x: typeof x === 'number' ? x.toFixed(1) : x, y, fill, 'font-size': size, 'text-anchor': anchor,
    'font-weight': weight, 'font-style': italic ? 'italic' : '',
  });
  node.textContent = content;
  return node;
}
