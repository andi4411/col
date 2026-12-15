// Zeigt die gefundenen Anstiege als Liste mit Häkchen, Abzeichen und Filter.

import { quaeldichUrl } from '../api/quaeldich.js';

const nf0 =new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function climbName(climb) {
  return climb.name || `Pass ohne Namen (${nf0.format(climb.topEle)} m)`;
}

export function formatKm(meters) {
  return `${nf1.format(meters / 1000)} km`;
}

// Woher der Pass stammt (die Anstiegswerte rechnet die App immer selbst)
export function sourceLabel(climb) {
  const names = { osm: 'OpenStreetMap', quaeldich: 'quäldich' };
  return (climb.sources || ['osm']).map((s) => names[s] || s).join(' + ');
}

// Kleines farbiges Abzeichen, z. B. "Kat. 2"
export function categoryBadge(category) {
  const badge = document.createElement('span');
  badge.className = 'cat-badge';
  badge.textContent = category.label;
  badge.style.background = category.color;
  badge.style.color = category.textColor;
  return badge;
}

// listElement: <ul>, climbs: Liste, selected: Set mit IDs,
// handlers: { onToggle(climb, checked), onFocus(climb) }
export function renderClimbList(listElement, climbs, minRank, selected, handlers) {
  listElement.innerHTML = '';
  const visible = climbs.filter((c) => c.categoryRank >= minRank);

  if (visible.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'climb-empty';
    empty.textContent = climbs.length === 0
      ? 'Keine Anstiege gefunden.'
      : 'Keine Anstiege in dieser Kategorie. Filter lockern?';
    listElement.appendChild(empty);
    return visible;
  }

  for (const climb of visible) {
    const item = document.createElement('li');
    item.className = 'climb-item';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = `climb-${climb.id}`;
    checkbox.checked = selected.has(climb.id);
    checkbox.setAttribute('aria-label', `${climbName(climb)} auswählen`);
    checkbox.addEventListener('change', () => handlers.onToggle(climb, checkbox.checked));

    const number = document.createElement('span');
    number.className = 'climb-number';
    number.textContent = climb.number;
    number.style.background = climb.category.color;
    number.style.color = climb.category.textColor;

    const body = document.createElement('label');
    body.className = 'climb-body';
    body.htmlFor = checkbox.id;

    const title = document.createElement('span');
    title.className = 'climb-title';
    title.textContent = climbName(climb) + ' ';
    title.appendChild(categoryBadge(climb.category));

    const stats = document.createElement('span');
    stats.className = 'climb-stats';
    stats.textContent = `${formatKm(climb.lengthM)} · ${nf0.format(climb.gainM)} Hm · Ø ${nf1.format(climb.avgGradient)} % · max. ${nf1.format(climb.maxGradient)} %`;

    const extra = document.createElement('span');
    extra.className = 'climb-extra';
    extra.textContent = climb.pavedEndCutM >= 50 // winzige Reste nicht erwähnen
      ? `Ende Asphalt ${nf0.format(climb.topEle)} m (letzte ${nf0.format(climb.pavedEndCutM)} m zum Passpunkt unbefestigt, nicht mitgezählt) · ${formatKm(climb.approachDistanceM)} vom Start · Quelle: ${sourceLabel(climb)}`
      : `Passhöhe ${nf0.format(climb.topEle)} m · ${formatKm(climb.approachDistanceM)} vom Start · Quelle: ${sourceLabel(climb)}`;

    // Andere Auffahrt gewählt: dazuschreiben, von wo
    if (climb.sideIndex > 0) extra.textContent = `Auffahrt ${climb.sideIndex + 1}: ${climb.sideLabel} · ${extra.textContent}`;

    // Bei Gravel: wie viel des Anstiegs unbefestigt ist (laut OpenStreetMap)
    if (climb.surface?.unpavedM >= 100) {
      extra.textContent += ` · davon ${formatKm(climb.surface.unpavedM)} Schotter/unbefestigt`;
    }

    body.append(title, stats, extra);

    if (climb.quaeldichId) {
      const link = document.createElement('a');
      link.className = 'climb-link';
      link.href = quaeldichUrl(climb.quaeldichId);
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'auf quäldich.de ansehen ↗';
      body.appendChild(link);
    }

    // Weitere Auffahrten (Seiten) dieses Anstiegs: Knopf + aufklappbare Auswahl
    const sidesInfo = handlers.sidesFor?.(climb);
    if (handlers.onSides && (sidesInfo || handlers.canShowSides?.(climb) !== false)) {
      const sidesBtn = document.createElement('button');
      sidesBtn.type = 'button';
      sidesBtn.className = 'link-button climb-sides-btn';
      const count = sidesInfo?.sides?.length;
      sidesBtn.textContent = sidesInfo?.open
        ? (count > 1 ? 'Karte: wieder alle Anstiege ▴' : 'Auffahrten ausblenden ▴')
        : count > 1 ? `${count} Auffahrten auf der Karte vergleichen ▾` : count ? 'Auffahrt auf der Karte zeigen ▾' : 'Andere Auffahrten zeigen ▾';
      sidesBtn.addEventListener('click', (event) => { event.preventDefault(); handlers.onSides(climb); });
      body.appendChild(sidesBtn);
    }


    const show = document.createElement('button');
    show.type = 'button';
    show.className = 'climb-show';
    show.title = 'Auf der Karte zeigen';
    show.setAttribute('aria-label', `${climbName(climb)} auf der Karte zeigen`);
    show.textContent = '⌖';
    show.addEventListener('click', () => handlers.onFocus(climb));

    item.append(checkbox, number, body, show);
    // Mehrere Auffahrten (feste Startorte, schon nach der Suche gemessen): Auswahl immer sichtbar
    if (sidesInfo?.open || sidesInfo?.sides?.length > 1) item.appendChild(sidesPanel(climb, sidesInfo, handlers));
    listElement.appendChild(item);
  }
  return visible;
}

// Auswahl der Auffahrten: farbiger Punkt (wie auf der Karte), Ort/Richtung, Kennzahlen
function sidesPanel(climb, info, handlers) {
  const panel = document.createElement('div');
  panel.className = 'climb-sides';



  const head = document.createElement('div');
  head.className = 'climb-sides-head';
  head.textContent = `Auffahrten ${climbName(climb)}`;
  panel.appendChild(head);

  if (info.loading || info.error || !info.sides) {
    const msg = document.createElement('div');
    msg.className = `climb-sides-msg${info.error ? ' error' : ''}`;
    msg.textContent = info.error || info.message || 'Suche Auffahrten …';
    panel.appendChild(msg);
    return panel;
  }
  if (info.chosen < 0) {
    const msg = document.createElement('div');
    msg.className = 'climb-sides-msg';
    msg.textContent = 'Dein Start liegt schon am Berg – bisher zählt nur das Stück ab dort. Wähle eine ganze Auffahrt, wenn du von unten hinauffahren willst.';
    panel.appendChild(msg);
  }
  if (info.sides.length === 1) {
    const msg = document.createElement('div');
    msg.className = 'climb-sides-msg';
    msg.textContent = 'Keine andere Auffahrt ab den bekannten Startorten gefunden – es bleibt bei dieser einen.';
    panel.appendChild(msg);
  }

  info.sides.forEach((side, i) => {
    const row = document.createElement('label');
    row.className = 'climb-side';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = `sides-${climb.id}`;
    radio.checked = i === info.chosen;
    radio.addEventListener('change', () => handlers.onPickSide(climb, i));
    const swatch = document.createElement('span');
    swatch.className = 'climb-side-swatch';
    swatch.style.background = side.color;
    swatch.style.color = side.textColor;
    swatch.textContent = i + 1;
    swatch.title = side.colorName;
    const text = document.createElement('span');
    text.className = 'climb-side-text';
    const title = document.createElement('strong');
    title.textContent = `Auffahrt ${i + 1} · ${side.sideLabel} `;
    title.appendChild(categoryBadge(side.category));
    const stats = document.createElement('span');
    stats.textContent = `${formatKm(side.lengthM)} · ${nf0.format(side.gainM)} Hm · Ø ${nf1.format(side.avgGradient)} % · max. ${nf1.format(side.maxGradient)} % · ab ${nf0.format(side.startEle)} m`;
    text.append(title, stats);
    // Woher der Startpunkt stammt (feste Startpunkte statt Suche aus Himmelsrichtungen)
    const sourceText = { list: 'Startpunkt aus deiner Liste', directory: 'Talort aus der Anstiege-Liste', wikipedia: 'Talort laut Wikipedia' }[side.startSource];
    if (sourceText) {
      const source = document.createElement('span');
      source.textContent = sourceText;
      text.appendChild(source);
    }
    if (side.surface?.unpavedM >= 100) {
      const gravel = document.createElement('span');
      gravel.textContent = `davon ${formatKm(side.surface.unpavedM)} Schotter/unbefestigt`;
      text.appendChild(gravel);
    }
    row.append(radio, swatch, text);
    panel.appendChild(row);
  });
  return panel;
}
