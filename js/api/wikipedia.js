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

// Talorte eines Passes aus der Infobox des deutschen Wikipedia-Artikels (Felder ORT1, ORT2 …), z. B.
// Stilfser Joch → ["Prad am Stilfserjoch", "Bormio"]. Der Artikel muss wie oben zum Namen passen und
// nahe an der Passhöhe liegen (≤ maxDistanceM). Nur Infobox Pass – Berge wie der Auerberg haben keine Talorte.
// Ergebnis: { title, url, towns: [...] } oder null
export async function passValleyTowns(name, point, maxDistanceM = 3000) {
  const article = await findArticleNear(name, point, maxDistanceM);
  if (!article) return null;
  const cacheKey = `wikitowns:v1:${article.title}`;
  const cached = readCache(cacheKey);
  if (cached !== null) return cached.result;

  const data = await query({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: article.title });
  const text = data.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content || '';
  let result = null;
  const start = text.indexOf('{{Infobox Pass');
  if (start >= 0) {
    const box = text.slice(start, start + 6000);
    const towns = [];
    for (const match of box.matchAll(/\|\s*ORT\d+\s*=\s*([^\n|]*(?:\|[^\n\]]*\]\][^\n|]*)?)/g)) {
      const town = cleanWikiText(match[1]);
      if (town && !towns.includes(town)) towns.push(town);
    }
    if (towns.length) result = { title: article.title, url: article.url, towns };
  }
  writeCache(cacheKey, { result });
  return result;
}

// [[Kematen in Tirol|Kematen]] → "Kematen in Tirol" (Linkziel = eindeutiger Ortsname), Vorlagen/Fußnoten weg
function cleanWikiText(raw) {
  const link = raw.match(/\[\[([^\]|]+)/);
  const text = link ? link[1] : raw;
  return text.replace(/<ref[^>]*>.*?<\/ref>|<ref[^>]*\/>|\{\{[^}]*\}\}|<[^>]+>|'''?/g, '').trim();
}
