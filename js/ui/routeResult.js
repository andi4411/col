// Zeigt das Ergebnis der Routenplanung: Kennzahlen, Hinweise und Höhenprofil.

import { renderElevationProfile } from './elevationProfile.js';
import { formatHours, compareWithWish } from '../logic/ridingTime.js';
import { climbName } from './climbList.js';
import { RIDING_TIME, BIKE_TYPES, DEFAULT_BIKE_TYPE, ROUTE_PLANNING } from '../settings.js';

const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// elements: { kpis, notes, profile, source }, plan: Ergebnis von planRoundTrip
export function renderRouteResult(elements, plan, wish, onProfileHover, startName) {
  const ridden = plan.climbs.filter((c) => !c.missing);

  // --- Kennzahlen ---
  elements.kpis.innerHTML = '';
  elements.kpis.append(
    kpi('Distanz', `${nf1.format(plan.distanceM / 1000)} km`, `Wunsch: ${wish.distanceKm} km`, plan.distanceVerdict.ok),
    kpi('Höhenmeter', `${nf0.format(plan.ascentM)} Hm`, 'bergauf gesamt'),
    kpi('Anstiege', `${ridden.length}`, categorySummary(ridden)),
    kpi('Fahrzeit', formatHours(plan.ridingTime.hours), wish.timeHours ? `Wunsch: ${formatHours(wish.timeHours)}` : 'Schätzung ohne Pausen',
      wish.timeHours ? compareWithWish(plan.ridingTime.hours, wish.timeHours).ok : undefined),
  );

  // --- Hinweise ---
  elements.notes.innerHTML = '';
  addNote(elements.notes, plan.distanceVerdict.text, plan.distanceVerdict.ok ? 'ok' : 'warn');
  if (plan.variantNote) addNote(elements.notes, plan.variantNote, 'info');
  if (plan.flat) addNote(elements.notes, 'Runde ohne gewählte Anstiege – von OpenRouteService als Rundtour ab deinem Start erzeugt. Höhenmeter können trotzdem anfallen.', 'info');
  if (plan.detourNote) addNote(elements.notes, plan.detourNote, 'info');
  if (plan.doubledM >= ROUTE_PLANNING.noteDoubledFromM) {
    addNote(elements.notes, `Auf etwa ${nf1.format(plan.doubledM / 1000)} km fährt die Route dieselbe Straße hin und zurück (ohne Sackgassen-Anstiege und Ortsausfahrt). Eine passende Runde ohne diese Doppelung ließ sich nicht finden.`, 'warn');
  }
  if (plan.unpavedM >= 50) { // kürzere Stücke wären als „0,0 km“ angezeigt
    if (plan.bikeType === 'gravel') {
      addNote(elements.notes, `Gravel-Runde: ${nf1.format(plan.unpavedM / 1000)} km davon sind unbefestigt (Schotter, Feld- und Forstwege laut OpenStreetMap).`, 'info');
    } else {
      addNote(elements.notes, `Achtung: Laut OpenStreetMap sind ${nf1.format(plan.unpavedM / 1000)} km dieser Runde nicht asphaltiert (Schotter, Erde o. Ä.). Der Routing-Dienst ließ sich nicht ganz auf Asphalt halten – vor der Fahrt auf der Karte prüfen.`, 'warn');
    }
  }
  const timeCheck = compareWithWish(plan.ridingTime.hours, wish.timeHours);
  if (timeCheck) addNote(elements.notes, timeCheck.text, timeCheck.ok ? 'ok' : 'warn');
  for (const climb of plan.climbs.filter((c) => c.missing)) {
    addNote(elements.notes, `${climbName(climb)}: auf der berechneten Route nicht als Anstieg erkennbar.`, 'warn');
  }

  // Reihenfolge der Anstiege mit den Werten, wie sie auf DIESER Route gefahren werden
  if (ridden.length > 0) {
    const list = document.createElement('ol');
    list.className = 'route-climbs';
    for (const c of ridden) {
      const item = document.createElement('li');
      item.innerHTML = `<span class="cat-badge" style="background:${c.category.color};color:${c.category.textColor}">${c.number} · ${c.category.label}</span> `;
      item.append(`${climbName(c)} – bei km ${nf1.format(c.startDistM / 1000)}: ${nf1.format(c.lengthM / 1000)} km, ${nf0.format(c.gainM)} Hm, Ø ${nf1.format(c.avgGradient)} %, max. ${nf1.format(c.maxGradient)} %`);
      list.appendChild(item);
    }
    elements.notes.appendChild(list);
  }

  // --- Höhenprofil ---
  renderElevationProfile(elements.profile, plan.profile, plan.climbs, onProfileHover, { startName });

  const bike = BIKE_TYPES[plan.bikeType] || BIKE_TYPES[DEFAULT_BIKE_TYPE];
  elements.source.textContent = `${bike.label}-Route und Höhen: OpenRouteService (${bike.orsProfile}), Höhen über 200 m geglättet. `
    + `Fahrzeit: Schätzung mit ${RIDING_TIME.flatSpeedKmh} km/h in der Ebene und ${nf0.format(RIDING_TIME.climbingVamMPerH)} Hm/h bergauf (änderbar in js/settings.js).`;
}

function kpi(label, value, sub, ok) {
  const box = document.createElement('div');
  box.className = 'kpi' + (ok === false ? ' kpi-warn' : '');
  const l = document.createElement('div');
  l.className = 'kpi-label';
  l.textContent = label;
  const v = document.createElement('div');
  v.className = 'kpi-value';
  v.textContent = value;
  const s = document.createElement('div');
  s.className = 'kpi-sub';
  s.textContent = sub;
  box.append(l, v, s);
  return box;
}

function addNote(container, text, kind) {
  const p = document.createElement('p');
  p.className = `route-note route-note-${kind}`;
  p.textContent = text;
  container.appendChild(p);
}

// z. B. "1× Kat. 2, 1× Kat. 3"
function categorySummary(climbs) {
  if (climbs.length === 0) return 'keine';
  const counts = new Map();
  for (const c of climbs) counts.set(c.category.label, (counts.get(c.category.label) || 0) + 1);
  return [...counts.entries()].map(([label, n]) => `${n}× ${label}`).join(', ');
}
