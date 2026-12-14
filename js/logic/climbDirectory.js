// Daten des Anstiege-Verzeichnisses: laden, filtern, sortieren, Kennzahlen und Abzeichen.
// Wird vom Reiter „Anstiege“ (js/ui/climbDirectory.js) und vom Poster (js/roadbook/poster.js) benutzt.
// Alle Zahlen stammen aus data/anstiege.json (echte Radrouten, siehe anstiege-bauen.html);
// hier wird nur gezählt, summiert und sortiert.

import { categoryFor, categoryRank } from './categories.js';
import { distanceM } from './profile.js';
import { CLIMB_BADGES } from '../settings.js';

// Länder: Ortssuche liefert 3-Buchstaben-Codes
export const COUNTRIES = {
  DEU: { name: 'Deutschland', flag: '🇩🇪', order: 1 },
  AUT: { name: 'Österreich', flag: '🇦🇹', order: 2 },
  CHE: { name: 'Schweiz', flag: '🇨🇭', order: 3 },
  LIE: { name: 'Liechtenstein', flag: '🇱🇮', order: 4 },
  ITA: { name: 'Italien', flag: '🇮🇹', order: 5 },
  FRA: { name: 'Frankreich', flag: '🇫🇷', order: 6 },
  SVN: { name: 'Slowenien', flag: '🇸🇮', order: 7 },
  AND: { name: 'Andorra', flag: '🇦🇩', order: 8 },
  ESP: { name: 'Spanien', flag: '🇪🇸', order: 9 },
  PRT: { name: 'Portugal', flag: '🇵🇹', order: 10 },
  BEL: { name: 'Belgien', flag: '🇧🇪', order: 11 },
  GBR: { name: 'Großbritannien', flag: '🇬🇧', order: 12 },
  NOR: { name: 'Norwegen', flag: '🇳🇴', order: 13 },
  ROU: { name: 'Rumänien', flag: '🇷🇴', order: 14 },
};

// Regionsnamen der Ortssuche → gebräuchliche deutsche Namen (nur Übersetzungen, nichts Neues)
const REGION_NAMES = {
  Valais: 'Wallis', Ticino: 'Tessin', Vaud: 'Waadt', Grisons: 'Graubünden', Uri: 'Uri', Bern: 'Bern',
  Glarus: 'Glarus', Schwyz: 'Schwyz', Fribourg: 'Freiburg', Genève: 'Genf',
  Bozen: 'Südtirol', Bolzano: 'Südtirol', 'Bozen-Südtirol': 'Südtirol', Trient: 'Trentino', Trento: 'Trentino',
  Piedmont: 'Piemont', Piemonte: 'Piemont', 'Valle d\'Aosta': 'Aostatal',
  Gorenjska: 'Oberkrain', 'Goriška': 'Görz (Goriška)',
  Catalonia: 'Katalonien', Catalunya: 'Katalonien', Canarias: 'Kanaren', 'Balearische Inseln': 'Balearen (Mallorca)',
  'Autonome Gemeinschaft Madrid': 'Madrid', 'Autonome Gemeinschaft Andalusien': 'Andalusien',
  'Valencianische Gemeinschaft': 'Valencia', Scotland: 'Schottland',
};

// Region für Anzeige und Filter: Italien → Südtirol/Trentino statt „Trentino-Südtirol“,
// Frankreich → Département (Savoie, Hautes-Alpes …), sonst Bundesland/Kanton/Region.
export function regionLabel(c) {
  let raw = c.region;
  if (c.country === 'FRA' && c.subRegion) raw = c.subRegion;
  if (c.country === 'ITA' && c.subRegion && /Trentino|Südtirol|Alto Adige/i.test(c.region || '')) raw = c.subRegion;
  if (!raw) return 'ohne Region';
  // „Département Savoie“ → „Savoie“
  raw = raw.replace(/^Département\s+/i, '');
  return REGION_NAMES[raw] || raw;
}

let loaded = null;

// Lädt data/anstiege.json und ergänzt je Anstieg: Kategorie, Region, Profil (Strecke + Höhe)
export async function loadDirectory() {
  if (loaded) return loaded;
  const response = await fetch('data/anstiege.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Die Datei data/anstiege.json fehlt (noch nicht gebaut?).');
  const data = await response.json();
  const climbs = (data.climbs || []).map((c) => {
    // Profil aus der gespeicherten Linie [lat, lon, ele]: Strecke ab Fuß in Metern
    let dist = 0;
    const profile = c.line.map((p, i) => {
      if (i > 0) dist += distanceM(c.line[i - 1][0], c.line[i - 1][1], p[0], p[1]);
      return { d: dist, ele: p[2] };
    });
    return {
      ...c,
      category: categoryFor(c.points),
      regionName: regionLabel(c),
      countryInfo: COUNTRIES[c.country] || { name: c.countryName || 'unbekannt', flag: '', order: 99 },
      profile,
    };
  });
  loaded = { climbs, data };
  return loaded;
}

// ---------- Filtern & Sortieren ----------

export const SORTS = {
  name: { label: 'Name', key: (c) => c.name, text: true },
  gain: { label: 'Höhenmeter', key: (c) => c.gainM },
  length: { label: 'Länge', key: (c) => c.lengthM },
  avg: { label: 'Ø Steigung', key: (c) => c.avgGradient },
  max: { label: 'max. Steigung', key: (c) => c.maxGradient },
  top: { label: 'Passhöhe', key: (c) => c.topEle },
  points: { label: 'Schwierigkeit (Punkte)', key: (c) => c.points },
  done: { label: 'zuletzt geschafft', key: (c, done) => done.get(c.id) || '' , text: true },
};

export const GROUPS = {
  none: { label: 'keine' },
  country: { label: 'Land' },
  region: { label: 'Region' },
  category: { label: 'Kategorie' },
};

export const DEFAULT_FILTER = {
  q: '', status: 'all', country: '', region: '', cat: '', sort: 'name', dir: 'asc', group: 'country',
  folder: '', // id eines Anstiege-Ordners ('' = alle)
};

// filter: wie DEFAULT_FILTER; done: Map id → doneAt
// Zeitraum eines Anstiege-Ordners als Text, z. B. „12.5.2026 – 18.5.2026“ ('' ohne Datum)
const dateFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric' });
export function folderDateText(folder) {
  const f = (d) => dateFmt.format(new Date(`${d}T12:00:00`));
  if (folder.dateFrom && folder.dateTo) {
    return folder.dateFrom === folder.dateTo ? f(folder.dateFrom) : `${f(folder.dateFrom)} – ${f(folder.dateTo)}`;
  }
  return folder.dateFrom ? f(folder.dateFrom) : folder.dateTo ? f(folder.dateTo) : '';
}

// folder: gewählter Anstiege-Ordner ({ climbIds }) oder null
export function applyFilter(climbs, filter, done, folder = null) {
  const q = filter.q.trim().toLowerCase();
  const inFolder = folder ? new Set(folder.climbIds) : null;
  const list = climbs.filter((c) => {
    if (inFolder && !inFolder.has(c.id)) return false;
    if (filter.status === 'done' && !done.has(c.id)) return false;
    if (filter.status === 'open' && done.has(c.id)) return false;
    if (filter.country && c.country !== filter.country) return false;
    if (filter.region && c.regionName !== filter.region) return false;
    if (filter.cat && c.category.id !== filter.cat) return false;
    if (q && !`${c.name} ${c.approach || ''} ${c.regionName} ${c.countryInfo.name}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const sort = SORTS[filter.sort] || SORTS.name;
  const sign = filter.dir === 'desc' ? -1 : 1;
  list.sort((a, b) => {
    const ka = sort.key(a, done);
    const kb = sort.key(b, done);
    const cmp = sort.text ? String(ka).localeCompare(String(kb), 'de') : ka - kb;
    return sign * cmp || a.name.localeCompare(b.name, 'de');
  });
  return list;
}

// Teilt eine (sortierte) Liste in Gruppen: [{ key, title, country (Code für die Flagge), climbs }]
export function groupClimbs(list, group) {
  if (!group || group === 'none') return [{ key: 'all', title: null, climbs: list }];
  const groups = new Map();
  for (const c of list) {
    let key; let title; let country = null; let order;
    if (group === 'country') {
      key = c.country || '?'; title = c.countryInfo.name; country = c.country; order = c.countryInfo.order;
    } else if (group === 'region') {
      key = `${c.country}|${c.regionName}`; title = c.regionName; country = c.country;
      order = c.countryInfo.order * 1000;
    } else {
      key = c.category.id; title = c.category.label; order = -categoryRank(c.category);
    }
    if (!groups.has(key)) groups.set(key, { key, title, country, order, climbs: [] });
    groups.get(key).climbs.push(c);
  }
  return [...groups.values()].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'de'));
}

// Länder und Regionen, die im Verzeichnis vorkommen (für die Auswahllisten)
export function countryOptions(climbs) {
  const codes = [...new Set(climbs.map((c) => c.country).filter(Boolean))];
  return codes
    .map((code) => ({ code, ...(COUNTRIES[code] || { name: code, flag: '', order: 99 }) }))
    .sort((a, b) => a.order - b.order);
}
export function regionOptions(climbs, country) {
  return [...new Set(climbs.filter((c) => !country || c.country === country).map((c) => c.regionName))]
    .sort((a, b) => a.localeCompare(b, 'de'));
}

// ---------- Kennzahlen ----------

// Summen über eine Liste von Anstiegen
export function totals(list) {
  return {
    count: list.length,
    gainM: list.reduce((s, c) => s + c.gainM, 0),
    lengthM: list.reduce((s, c) => s + c.lengthM, 0),
    highest: list.reduce((best, c) => (!best || c.topEle > best.topEle ? c : best), null),
    passes: new Set(list.map((c) => c.slug)).size,
  };
}

// ---------- Abzeichen ----------

// Wert einer Kennzahl für die geschafften Anstiege
function metricValue(metric, doneList, allClimbs) {
  if (metric === 'count') return doneList.length;
  if (metric.startsWith('cat:')) return doneList.filter((c) => c.category.id === metric.slice(4)).length;
  if (metric === 'gain') return doneList.reduce((s, c) => s + c.gainM, 0);
  if (metric === 'highTop') return doneList.filter((c) => c.topEle >= CLIMB_BADGES.highTopM).length;
  if (metric === 'steep') return doneList.filter((c) => c.avgGradient >= CLIMB_BADGES.steepAvgPercent).length;
  if (metric === 'sides') {
    const perPass = new Map();
    for (const c of doneList) perPass.set(c.slug, (perPass.get(c.slug) || 0) + 1);
    return [...perPass.values()].filter((n) => n >= 2).length;
  }
  if (metric === 'countries') return new Set(doneList.map((c) => c.country).filter(Boolean)).size;
  if (metric === 'regions') {
    const doneIds = new Set(doneList.map((c) => c.id));
    const byRegion = new Map();
    for (const c of allClimbs) {
      const key = `${c.country}|${c.regionName}`;
      if (!byRegion.has(key)) byRegion.set(key, []);
      byRegion.get(key).push(c);
    }
    return [...byRegion.values()]
      .filter((list) => list.length >= CLIMB_BADGES.regionMinClimbs && list.every((c) => doneIds.has(c.id))).length;
  }
  return 0;
}

// Ergebnis je Abzeichen: { ...badge, value, tier (-1 = noch keins), tierName, color, next (nächste Schwelle oder null) }
export function evaluateBadges(allClimbs, done) {
  const doneList = allClimbs.filter((c) => done.has(c.id));
  return CLIMB_BADGES.list.map((badge) => {
    const value = metricValue(badge.metric, doneList, allClimbs);
    let tier = -1;
    badge.tiers.forEach((threshold, i) => { if (value >= threshold) tier = i; });
    return {
      ...badge,
      value,
      tier,
      tierName: tier >= 0 ? CLIMB_BADGES.tierNames[tier] : null,
      color: tier >= 0 ? CLIMB_BADGES.tierColors[tier] : null,
      reached: tier >= 0 ? badge.tiers[tier] : null,
      next: tier + 1 < badge.tiers.length ? badge.tiers[tier + 1] : null,
    };
  });
}
