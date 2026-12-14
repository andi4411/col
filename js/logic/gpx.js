// Erzeugt eine GPX-Datei (Version 1.1) aus der geplanten Route.
//
// Aufbau, den Garmin Connect, Wahoo, Komoot, Strava usw. verstehen:
// - <metadata> mit Name der Route
// - <wpt> je Anstieg an der Passhöhe (Name + Kategorie) – optional, stört nicht
// - <trk> mit genau einem <trkseg> und allen Routenpunkten inkl. <ele> (Höhe)
// Die Punkte sind die ungeglätteten Originalpunkte von OpenRouteService.

const CREATOR = 'COL';

// coordinates: [[lon, lat, ele], …], name: Text, climbs: Anstiege der Route
export function buildGpx({ name, coordinates, climbs = [], description = '' }) {
  const safeName = escapeXml(name || 'Rennrad-Runde');
  const lines = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(`<gpx version="1.1" creator="${CREATOR}" xmlns="http://www.topografix.com/GPX/1/1" `
    + 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" '
    + 'xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">');
  lines.push('  <metadata>');
  lines.push(`    <name>${safeName}</name>`);
  if (description) lines.push(`    <desc>${escapeXml(description)}</desc>`);
  lines.push(`    <time>${new Date().toISOString()}</time>`);
  lines.push('  </metadata>');

  // Passhöhen als Wegpunkte, nummeriert in Fahrtreihenfolge
  climbs.filter((c) => !c.missing).forEach((climb, i) => {
    lines.push(`  <wpt lat="${fmt(climb.lat)}" lon="${fmt(climb.lon)}">`);
    if (Number.isFinite(climb.topEle)) lines.push(`    <ele>${Math.round(climb.topEle)}</ele>`);
    lines.push(`    <name>${escapeXml(`${i + 1}. ${climb.name || 'Anstieg'} (${climb.category.label})`)}</name>`);
    lines.push('    <sym>Summit</sym>');
    lines.push('  </wpt>');
  });

  lines.push('  <trk>');
  lines.push(`    <name>${safeName}</name>`);
  lines.push('    <type>cycling</type>');
  lines.push('    <trkseg>');
  let previous = null;
  for (const [lon, lat, ele] of coordinates) {
    // doppelte Punkte direkt hintereinander weglassen
    const key = `${fmt(lat)},${fmt(lon)}`;
    if (key === previous) continue;
    previous = key;
    lines.push(Number.isFinite(ele)
      ? `      <trkpt lat="${fmt(lat)}" lon="${fmt(lon)}"><ele>${ele.toFixed(1)}</ele></trkpt>`
      : `      <trkpt lat="${fmt(lat)}" lon="${fmt(lon)}"></trkpt>`);
  }
  lines.push('    </trkseg>');
  lines.push('  </trk>');
  lines.push('</gpx>');
  return lines.join('\n');
}

// Startet den Download im Browser
export function downloadGpx(gpxText, name) {
  const blob = new Blob([gpxText], { type: 'application/gpx+xml' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileNameFor(name)}.gpx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// "München Ausfahrt 1" → "Muenchen-Ausfahrt-1" (sicher für alle Geräte)
export function fileNameFor(name) {
  const cleaned = (name || 'Rennrad-Runde')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'Rennrad-Runde';
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const fmt = (x) => x.toFixed(6);
