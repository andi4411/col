// Sucht Pässe in OpenStreetMap über die Overpass API.
// Nur Pässe, die auf einer für Rennräder geeigneten Straße liegen.
//
// Die öffentlichen Overpass-Server sind oft ausgelastet. Deshalb:
// - jede Anfrage hat eine Zeitgrenze,
// - bei "überlastet" wird kurz gewartet und der nächste Server probiert,
// - Ergebnisse werden einen Tag lang zwischengespeichert.

import { readCache, writeCache } from '../storage/cache.js';

const TIMEOUT_MS = 60000;
const RETRY_WAIT_MS = 3000;
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function findPasses(config, center, radiusM, roadTypes) {
  const cacheKey = `passes:v2:${center.lat.toFixed(3)},${center.lon.toFixed(3)}:${Math.round(radiusM)}:${roadTypes.join(',')}`;
  const cached = readCache(cacheKey, CACHE_MAX_AGE_MS);
  if (cached) return cached;

  const roadRegex = `^(${roadTypes.join('|')})$`;
  const query = `
    [out:json][timeout:55];
    node(around:${Math.round(radiusM)},${center.lat},${center.lon})["mountain_pass"="yes"]->.passes;
    way(bn.passes)["highway"~"${roadRegex}"]["bicycle"!="no"]->.roads;
    node.passes(w.roads);
    out body;`;

  const urls = config.overpassUrls?.length ? config.overpassUrls : [config.overpassUrl];
  const problems = [];

  for (let i = 0; i < urls.length; i++) {
    const host = new URL(urls[i]).host;
    try {
      const data = await postWithTimeout(urls[i], query);
      const passes = data.elements.map((element) => ({
        id: `osm-node-${element.id}`,
        osmId: element.id,
        lat: element.lat,
        lon: element.lon,
        name: element.tags.name || null,
        sourceEle: element.tags.ele ? Number.parseFloat(element.tags.ele) : null,
      }));
      writeCache(cacheKey, passes);
      return passes;
    } catch (error) {
      problems.push(`${host}: ${error.message}`);
      if (i < urls.length - 1) await sleep(RETRY_WAIT_MS);
    }
  }
  throw new Error(`Die Overpass-Server (OpenStreetMap-Suche) sind gerade überlastet. Bitte in ein paar Minuten erneut versuchen. (${problems.join('; ')})`);
}

async function postWithTimeout(url, query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      body: new URLSearchParams({ data: query }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(response.status === 429 ? 'zu viele Anfragen' : `Fehler ${response.status}`);
    }
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('unerwartete Antwort');
    }
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('keine Antwort');
    if (error instanceof TypeError) throw new Error('nicht erreichbar');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
