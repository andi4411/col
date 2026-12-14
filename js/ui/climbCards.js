// Roadbook-Karten für jeden Anstieg (Papier-Roadbook):
// Kopf mit Nummer, Name und Kategorie-Wappen, Kennzahlen und ein kleines Profil,
// bei dem jeder Kilometer nach seiner Steigung eingefärbt ist (mit Steigung als Zahl).

import { GRADIENT_COLORS } from '../settings.js';
import { climbName } from './climbList.js';
import { quaeldichUrl } from '../api/quaeldich.js';
import {
  PROFILE_STYLE as S, gradientColor, badgeParts, sample, shade, svgEl, txt,
} from './elevationProfile.js';

const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export { gradientColor };

// container: HTML-Element, climbs: Anstiege der Route (mit kmSegments, startDistM …),
// profile: geglättetes Profil der ganzen Route
export function renderClimbCards(container, climbs, profile) {
  container.innerHTML = '';
  const ridden = climbs.filter((c) => !c.missing);
  if (ridden.length === 0) return;

  const heading = document.createElement('h3');
  heading.className = 'roadbook-heading';
  heading.textContent = 'Die Anstiege';
  container.append(heading, legend());

  for (const climb of ridden) container.appendChild(card(climb, profile));
}

function card(climb, profile) {
  const article = document.createElement('article');
  article.className = 'climb-card';
  article.style.setProperty('--cat-color', climb.category.color);

  const head = document.createElement('header');
  head.className = 'climb-card-head';
  head.innerHTML = `<span class="climb-card-number">${climb.number}</span>`;
  const title = document.createElement('span');
  title.className = 'climb-card-title';
  title.textContent = climbName(climb);
  head.append(title, shieldBadge(climb.category));

  const facts = document.createElement('dl');
  facts.className = 'climb-card-facts';
  addFact(facts, 'ab km', nf1.format(climb.startDistM / 1000));
  addFact(facts, 'Länge', `${nf1.format(climb.lengthM / 1000)} km`);
  addFact(facts, 'Höhenmeter', `${nf0.format(climb.gainM)} m`);
  addFact(facts, 'Ø Steigung', `${nf1.format(climb.avgGradient)} %`);
  addFact(facts, 'max.', `${nf1.format(climb.maxGradient)} %`);
  addFact(facts, 'Passhöhe', `${nf0.format(climb.topEle)} m`);

  article.append(head, facts, miniProfile(climb, profile));

  if (climb.quaeldichId) {
    const link = document.createElement('a');
    link.className = 'climb-link';
    link.href = quaeldichUrl(climb.quaeldichId);
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'auf quäldich.de ansehen ↗';
    article.appendChild(link);
  }
  return article;
}

// Kleines Wappen mit der Kategorie (wie im Etappenprofil)
function shieldBadge(category) {
  const svg = svgEl('svg', { viewBox: '-17 -2 34 36', class: 'cat-shield', role: 'img', 'aria-label': category.label });
  svg.append(...badgeParts(category));
  return svg;
}

function addFact(dl, label, value) {
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  // Bezeichnung und Wert als Paar zusammenhalten
  const pair = document.createElement('div');
  pair.append(dt, dd);
  dl.appendChild(pair);
}

// Kleines Profil: je Kilometer eine farbige Fläche (mit 3D-Kante) und die Steigung als Zahl
function miniProfile(climb, profile) {
  const W = 560;
  const H = 196;
  const ex = S.extrude ? { dx: 6, dy: -6 } : { dx: 0, dy: 0 };
  const m = { top: 16, right: 12 + ex.dx, bottom: 26, left: 64 };
  const plotW = W - m.left - m.right;
  const plotH = H - m.top - m.bottom + ex.dy;
  const baseY = H - m.bottom;
  const start = climb.startDistM;
  const total = climb.lengthM;
  const lo = Math.floor((climb.startEle - 20) / 50) * 50;
  const hi = Math.ceil((climb.topEle + 10) / 50) * 50;
  const x = (off) => m.left + (off / total) * plotW;
  const y = (e) => baseY - ((e - lo) / (hi - lo)) * plotH;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'mini-profile', role: 'img', 'aria-label': `Steigungsprofil ${climbName(climb)}` });
  svg.style.fontFamily = S.font;

  const area = (from, to, dx = 0, dy = 0) => {
    const pts = sample(profile, start + from, start + to, 10);
    return `M${(x(from) + dx).toFixed(1)},${(baseY + dy).toFixed(1)} `
      + pts.map((p) => `L${(x(p.dist - start) + dx).toFixed(1)},${(y(p.ele) + dy).toFixed(1)}`).join(' ')
      + ` L${(x(to) + dx).toFixed(1)},${(baseY + dy).toFixed(1)} Z`;
  };
  if (S.extrude) {
    for (const seg of climb.kmSegments) {
      svg.append(svgEl('path', { d: area(seg.fromM, seg.toM, ex.dx, ex.dy), fill: shade(gradientColor(seg.gradient), S.sideShade) }));
    }
  }
  for (const seg of climb.kmSegments) {
    const color = gradientColor(seg.gradient);
    svg.append(svgEl('path', { d: area(seg.fromM, seg.toM), fill: color }));
    const segTop = sample(profile, start + seg.fromM, start + seg.fromM, 1)[0].ele;
    svg.append(svgEl('line', { x1: x(seg.fromM), x2: x(seg.fromM), y1: baseY, y2: y(segTop), stroke: S.kmDivider, 'stroke-width': 1.2 }));
    // Steigung als Zahl (nur wenn genug Platz)
    if (x(seg.toM) - x(seg.fromM) >= 30) {
      svg.append(txt((x(seg.fromM) + x(seg.toM)) / 2, baseY - 9, nf1.format(seg.gradient), { fill: textOn(color), size: 14, anchor: 'middle', weight: 700 }));
    }
    // Kilometer unten (nicht, wenn sie mit der Endangabe kollidieren würde)
    if (x(total) - x(seg.fromM) > 44 || seg.fromM === 0) {
      svg.append(txt(x(seg.fromM), H - 8, nf0.format(seg.fromM / 1000), { fill: S.muted, size: 12, anchor: 'middle' }));
    }
  }
  const line = sample(profile, start, start + total, Math.max(10, total / 160));
  svg.append(svgEl('path', {
    d: line.map((p, i) => `${i ? 'L' : 'M'}${x(p.dist - start).toFixed(1)},${y(p.ele).toFixed(1)}`).join(' '),
    fill: 'none', stroke: S.line, 'stroke-width': S.lineWidth ?? 2, 'stroke-linejoin': 'round',
  }));
  svg.append(txt(x(total), H - 8, `${nf1.format(total / 1000)} km`, { fill: S.text, size: 12, anchor: 'end', weight: 700 }));
  svg.append(txt(m.left - 8, y(climb.startEle) + 4, `${nf0.format(climb.startEle)} m`, { fill: S.muted, size: 12, anchor: 'end' }));
  svg.append(txt(m.left - 8, y(climb.topEle) + 4, `${nf0.format(climb.topEle)} m`, { fill: S.text, size: 12, anchor: 'end', weight: 700 }));
  return svg;
}

// Legende der Steigungsfarben
function legend() {
  const box = document.createElement('div');
  box.className = 'gradient-legend';
  const title = document.createElement('span');
  title.className = 'legend-title';
  title.textContent = 'Steigung je km';
  box.appendChild(title);
  const sorted = [...GRADIENT_COLORS].sort((a, b) => a.fromPercent - b.fromPercent);
  sorted.forEach((g, i) => {
    const next = sorted[i + 1];
    const label = g.fromPercent === -Infinity
      ? `unter ${next.fromPercent} %`
      : next ? `${g.fromPercent}–${next.fromPercent} %` : `ab ${g.fromPercent} %`;
    const item = document.createElement('span');
    item.innerHTML = `<i style="background:${g.color}"></i>`;
    item.append(label);
    box.appendChild(item);
  });
  return box;
}

// Weiße oder dunkle Schrift auf dieser Farbe?
function textOn(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum < 150 ? '#ffffff' : '#1b2a41';
}
