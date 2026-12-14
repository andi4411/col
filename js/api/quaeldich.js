// Pässe aus dem quäldich-Pässelexikon.
//
// Quelle: "Elementare Geodaten des quäldich-Pässelexikons" (Name, Koordinaten, Höhe),
// © quaeldich.de, Lizenz ODbL 1.0 – https://www.quaeldich.de/impressum/
// Die Datei liegt lokal in data/quaeldich-paesse.geojson, weil quaeldich.de
// den Abruf direkt aus dem Browser nicht zulässt.
// Aktualisieren: Datei unter
//   https://www.quaeldich.de/common/js/paesse_geojson.php?license=odbl
// im Browser herunterladen und in data/ ersetzen.
//
// WICHTIG: Nur diese freien Grunddaten verwenden. Texte, Bilder, Profile und
// Steigungswerte von quaeldich.de sind urheberrechtlich geschützt.

import { distanceM } from '../logic/profile.js';

const DATA_URL = 'data/quaeldich-paesse.geojson';
export const QUAELDICH_ATTRIBUTION = 'Pässe: <a href="https://www.quaeldich.de/" target="_blank" rel="noopener">quaeldich.de</a> (ODbL)';

let allPasses = null; // wird nur einmal geladen

async function loadAll() {
  if (allPasses) return allPasses;
  const response = await fetch(DATA_URL);
  if (!response.ok) throw new Error('Datei data/quaeldich-paesse.geojson nicht gefunden.');
  const data = await response.json();
  allPasses = data.features
    .filter((f) => f.geometry?.type === 'Point')
    .map((f) => ({
      id: `qd-${f.properties.TextID}`,
      quaeldichId: f.properties.TextID,
      lon: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      name: f.properties.name || null,
      sourceEle: typeof f.properties.ele === 'number' ? f.properties.ele : null,
    }));
  return allPasses;
}

// Alle quäldich-Pässe im Umkreis (Luftlinie) um center
export async function findQuaeldichPasses(center, radiusM) {
  const passes = await loadAll();
  return passes
    .filter((p) => distanceM(center.lat, center.lon, p.lat, p.lon) <= radiusM)
    .map((p) => ({ ...p, sources: ['quaeldich'] }));
}

// Link zur Seite des Passes auf quaeldich.de
export function quaeldichUrl(quaeldichId) {
  return `https://www.quaeldich.de/paesse/${encodeURIComponent(quaeldichId)}/`;
}
