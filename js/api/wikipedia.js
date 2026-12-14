// Kurztexte aus der deutschsprachigen Wikipedia.
// Texte stehen unter CC BY-SA 4.0 – Quelle und Lizenz müssen angezeigt werden.
//
// Damit kein falscher Artikel erwischt wird (z. B. "Kesselberg" gibt es mehrfach),
// wird ein Artikel nur genommen, wenn
//   1. sein Titel den gesuchten Namen enthält und
//   2. seine Koordinaten nahe am gesuchten Ort liegen.
// Findet sich nichts Passendes, gibt es keinen Text – es wird nichts erfunden.

import { readCache, writeCache } from '../storage/cache.js';
import { distanceM } from '../logic/profile.js';

const API = 'https://de.wikipedia.org/w/api.php';
export const WIKIPEDIA_LICENSE = { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/deed.de' };

async function query(params) {
  const url = new URL(API);
  const all = { format: 'json', formatversion: '2', origin: '*', ...params };
  for (const [key, value] of Object.entries(all)) url.searchParams.set(key, value);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Wikipedia antwortet mit Fehler ${response.status}.`);
  return response.json();
}

// Sucht einen Artikel zu "name" in der Nähe von point (lat/lon), höchstens maxDistanceM entfernt.
// Ergebnis: { title, url, extract } oder null
export async function findArticleNear(name, point, maxDistanceM, sentences = 3) {
  const cleanName = name.replace(/\s*\(.*\)\s*/g, '').trim();
  if (cleanName.length < 3) return null;

  const cacheKey = `wiki:v1:${cleanName}:${point.lat.toFixed(2)},${point.lon.toFixed(2)}:${maxDistanceM}:${sentences}`;
  const cached = readCache(cacheKey);
  if (cached !== null) return cached.article;

  const data = await query({
    action: 'query',
    generator: 'search',
    gsrsearch: cleanName,
    gsrlimit: '10',
    prop: 'coordinates|extracts|info',
    inprop: 'url',
    exintro: '1',
    explaintext: '1',
    exsentences: String(sentences),
    exlimit: '10',
    colimit: '10',
  });

  const pages = (data.query?.pages || [])
    .filter((p) => p.coordinates?.length && p.extract)
    .filter((p) => normalize(p.title).includes(normalize(cleanName)))
    .map((p) => ({
      page: p,
      dist: distanceM(point.lat, point.lon, p.coordinates[0].lat, p.coordinates[0].lon),
    }))
    .filter((c) => c.dist <= maxDistanceM)
    .sort((a, b) => a.dist - b.dist);

  const article = pages.length
    ? { title: pages[0].page.title, url: pages[0].page.fullurl, extract: tidy(pages[0].page.extract) }
    : null;
  writeCache(cacheKey, { article });
  return article;
}

function normalize(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
}

// Entfernt leere Klammern (z. B. von entfernten Lautschriften) und doppelte Leerzeichen
function tidy(text) {
  return text
    .replace(/\(\s*[,;]?\s*\)/g, '')
    .replace(/\s+([,.;])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
