// Packt alle Routen eines Ordners als GPX-Dateien in eine ZIP-Datei.
// JSZip wird in index.html aus dem Internet geladen (globale Variable JSZip).

import { buildGpx, fileNameFor } from './gpx.js';

// entries: [{ route, day }] in Ordner-Reihenfolge
export async function buildFolderZip(entries) {
  if (typeof JSZip === 'undefined') {
    throw new Error('Die ZIP-Bibliothek konnte nicht geladen werden (Internetverbindung?).');
  }
  const zip = new JSZip();
  const used = new Set();
  entries.forEach(({ route, day }, i) => {
    // Dateiname mit Tag bzw. laufender Nummer, damit die Reihenfolge erhalten bleibt
    const prefix = day ? `Tag-${String(day).padStart(2, '0')}` : String(i + 1).padStart(2, '0');
    let name = `${prefix}_${fileNameFor(route.name)}`;
    let n = 2;
    while (used.has(name)) name = `${prefix}_${fileNameFor(route.name)}-${n++}`;
    used.add(name);

    const km = (route.plan.distanceM / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 });
    zip.file(`${name}.gpx`, buildGpx({
      name: route.name,
      coordinates: route.plan.coordinates,
      climbs: route.plan.climbs,
      description: `${km} km, ${route.plan.ascentM} Hm – geplant mit COL (Route: OpenRouteService)`,
    }));
  });
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

// Lädt beliebige Daten (Blob) als Datei herunter
export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
