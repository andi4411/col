// Straßenbelag und Wegart aus OpenRouteService ("extra_info"), Daten aus OpenStreetMap.
// ORS liefert Abschnitte als [vonIndex, bisIndex, Wert] bezogen auf die Routenpunkte.

import { SURFACE_CHECK } from '../settings.js';

// Belag-Codes von OpenRouteService
// 0 unbekannt, 1 befestigt, 2 unbefestigt, 3 Asphalt, 4 Beton, 5 Kopfsteinpflaster, 6 Metall,
// 7 Holz, 8 verdichteter Schotter, 9 feiner Schotter, 10 Schotter, 11 Erde, 12 Naturboden,
// 13 Eis, 14 Pflastersteine, 15 Sand, 16 Holzschnitzel, 17 Gras, 18 Rasengitter
const UNPAVED_SURFACES = new Set([2, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18]);
const UNKNOWN_SURFACE = 0;
// Wegart-Codes: 4 Pfad, 5 Wirtschafts-/Forstweg ("track"), 7 Fußweg, 8 Treppe
const NON_ROAD_WAYTYPES = new Set([4, 5, 7, 8]);

// Wie viele Meter zwischen fromDist und toDist (Strecke ab Start) sind unbefestigt,
// ohne Belagsangabe bzw. Wirtschaftsweg/Pfad? rawProfile = buildProfile(coordinates).
export function surfaceStats(rawProfile, extras, fromDist = 0, toDist = Infinity) {
  const stats = { unpavedM: 0, unknownM: 0, nonRoadM: 0, known: Boolean(extras?.surface) };
  if (!extras?.surface) return stats;
  const lengthOf = (from, to) => {
    const a = Math.max(rawProfile[from].dist, fromDist);
    const b = Math.min(rawProfile[Math.min(to, rawProfile.length - 1)].dist, toDist);
    return Math.max(0, b - a);
  };
  for (const [from, to, value] of extras.surface) {
    if (UNPAVED_SURFACES.has(value)) stats.unpavedM += lengthOf(from, to);
    else if (value === UNKNOWN_SURFACE) stats.unknownM += lengthOf(from, to);
  }
  for (const [from, to, value] of extras.waytype || []) {
    if (NON_ROAD_WAYTYPES.has(value)) stats.nonRoadM += lengthOf(from, to);
  }
  stats.unpavedM = Math.round(stats.unpavedM);
  stats.unknownM = Math.round(stats.unknownM);
  stats.nonRoadM = Math.round(stats.nonRoadM);
  return stats;
}

// Unbefestigtes Stück ganz am Ende der Route (z. B. Schotterweg vom Straßenende zum Passpunkt).
// Liefert { index, lengthM }: index = letzter befestigter Punkt, lengthM = Länge des Schotterstücks.
export function trailingUnpaved(rawProfile, extras) {
  const ranges = extras?.surface;
  if (!ranges?.length) return { index: rawProfile.length - 1, lengthM: 0 };
  let index = rawProfile.length - 1;
  for (let k = ranges.length - 1; k >= 0; k--) {
    const [from, , value] = ranges[k];
    if (!UNPAVED_SURFACES.has(value)) break;
    index = from;
  }
  index = Math.min(index, rawProfile.length - 1);
  return { index, lengthM: Math.round(rawProfile[rawProfile.length - 1].dist - rawProfile[index].dist) };
}

// Ist dieser Anstieg mit dem Rennrad fahrbar (nur Asphalt/befestigt)?
export function isRoadBikeSurface(stats) {
  if (!stats?.known) return true; // keine Angabe vom Dienst → nicht aussortieren
  return stats.unpavedM <= SURFACE_CHECK.maxUnpavedM
    && (!SURFACE_CHECK.excludeTracks || stats.nonRoadM <= SURFACE_CHECK.maxUnpavedM);
}
