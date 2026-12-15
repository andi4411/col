// Weitere Auffahrten eines Anstiegs („von welcher Seite will ich hoch?“) – beim Planen.
//
// Die Suche misst jeden Pass nur von der Seite, aus der man vom Start kommt. Auf Wunsch holt
// diese Datei für EINEN Pass Radrouten aus mehreren Himmelsrichtungen zur Passhöhe
// (CLIMB_SIDES in settings.js) und misst daraus die Auffahrten – mit demselben Verfahren wie
// die Suche (analyseApproach). Liegen zwei Auffahrten großteils auf derselben Straße, zählen sie
// einmal. Nichts wird geschätzt: Findet der Dienst keine Route, fehlt die Richtung einfach.

import { CLIMB_SIDES, CLIMB_DETECTION, BIKE_TYPES, DEFAULT_BIKE_TYPE } from '../settings.js';
import { routeWithElevation } from '../api/ors.js';
import { placeInfoAt, searchPlaces } from '../api/geocode.js';
import { passValleyTowns } from '../api/wikipedia.js';
import { analyseApproach } from './climbs.js';
import { distanceM } from './profile.js';
import { categoryFor, categoryRank } from './categories.js';
import { isRoadBikeSurface } from './surface.js';
import { readCache, writeCache } from '../storage/cache.js';

// Punkt in Himmelsrichtung bearing (Grad) und Entfernung distKm (Näherung)
function pointAt(origin, bearingDeg, distKm) {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (Math.cos(rad) * distKm) / 111.32;
  const dLon = (Math.sin(rad) * distKm) / (111.32 * Math.cos((origin.lat * Math.PI) / 180));
  return { lat: origin.lat + dLat, lon: origin.lon + dLon };
}

// Himmelsrichtung von a nach b als Wort („von Nordwesten“)
const DIRECTIONS = ['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten'];
function directionWord(from, to) {
  const y = to.lon - from.lon;
  const x = (to.lat - from.lat) / Math.cos((from.lat * Math.PI) / 180);
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return DIRECTIONS[Math.round(deg / 45) % 8];
}

// Beginnt Auffahrt a auf der Straße von Auffahrt b? (Fuß von a liegt nah an der Linie von b)
function footOn(a, b) {
  const [lat, lon] = a.line[0];
  return b.line.some(([la, lo]) => distanceM(lat, lon, la, lo) <= CLIMB_SIDES.sameRoadToleranceM);
}

// Gleiche Auffahrt, wenn eine auf der anderen beginnt (nur kürzer/länger).
// Dass sich zwei Auffahrten oben treffen, ist normal (gleicher Gipfel) und macht sie nicht gleich.
// Sonst zählt: Hat JEDE der beiden ein eigenes Stück Straße (nicht auf der anderen) mit nennenswerten
// Höhenmetern? Dann sind es zwei Auffahrten. Nur ein anderer Weg unten im flachen Tal (z. B. Umweg um eine
// Sperrstelle oder Start auf einer Parallelstraße) macht noch keine eigene Auffahrt.
function sameRoad(a, b) {
  if (footOn(a, b) || footOn(b, a)) return true;
  return !(hasOwnClimb(a, b) && hasOwnClimb(b, a));
}

// Ist Auffahrt a gleich „deiner Anfahrt“ p? „deine Anfahrt“ ist oft nur das obere Teilstück (Auerberg: 1,5 km
// Gipfelstraße ab einer Kreuzung, die auf ALLEN Auffahrten liegt) – dann taugt der Linienvergleich nicht.
// Entscheidend ist, woher du kamst: Führt a über den Punkt deiner Anfahrt 500 m unterhalb des Fußes
// (approachPoint), ist es deine Straße (nur länger). Sonst ist a eine eigene Auffahrt, außer sie beginnt auf
// deinem Stück oder hat kein eigenes Steigungsstück. Ohne approachPoint (alte Daten): wie sameRoad.
function sameAsPiece(a, p) {
  if (!p.approachPoint) return sameRoad(a, p);
  const [lat, lon] = p.approachPoint;
  // Deine Straße – aber mit deutlich mehr Höhenmetern ist sie die ganze Auffahrt, von der „deine Anfahrt“
  // nur das obere Stück zählt (Auerberg ab Marktoberdorf: 1,5 km gezählt, ganze Auffahrt ab Stötten 7,3 km).
  if (a.line.some(([la, lo]) => distanceM(lat, lon, la, lo) <= CLIMB_SIDES.sameRoadToleranceM)) {
    return a.gainM < CLIMB_SIDES.fullerGainFactor * p.gainM;
  }
  return footOn(a, p) || !hasOwnClimb(a, p);
}

// Ganze Auffahrt über deine Straße, gemessen ab climb.approachFarPoint (oder null). Eigener Zwischenspeicher,
// weil sie vom Startort abhängt (die übrigen Auffahrten nicht).
async function wholeAscentFromYourRoute(config, climb, bike, bikeKey) {
  if (!climb.approachFarPoint) return null;
  const [lat, lon] = climb.approachFarPoint;
  const key = `sideown:v2:${bikeKey}${climb.id}:${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = readCache(key);
  if (cached) return cached.side || null;
  // über den Punkt deiner Anfahrt (approachPoint) und deinen Fuß → genau deine Straße, nicht die, die der Routenplaner wählt
  const via = [climb.approachPoint, climb.line[0]].filter(Boolean).map(([la, lo]) => ({ lat: la, lon: lo }));
  const side = await measureFrom(config, climb, { lat, lon }, bike, null, via);
  if (side) {
    try {
      side.footPlace = (await placeInfoAt(config, side.line[0][0], side.line[0][1]))?.place || null;
    } catch (error) {
      if (error.status === 401 || error.status === 403) throw error;
      side.footPlace = null;
    }
  }
  writeCache(key, { side });
  return side;
}

// Führt Auffahrt a über deinen Anfahrtspunkt (500 m unterhalb des Fußes von p)?
function viaApproach(a, p) {
  if (!p.approachPoint) return false;
  const [lat, lon] = p.approachPoint;
  return a.line.some(([la, lo]) => distanceM(lat, lon, la, lo) <= CLIMB_SIDES.sameRoadToleranceM);
}

// Feste Startpunkte: eigene Liste (data/auffahrten-startpunkte.json), Talorte aus der Liste des
// Anstiege-Verzeichnisses (data/anstiege-liste.json) und Talorte aus den Wikipedia-Infoboxen
// (data/startorte-wikipedia.json, einmal gebaut). Einmal laden, dann im Speicher.
let startListsPromise = null;
let startLists = null;
export function loadStartLists() {
  if (!startListsPromise) {
    const get = (url) => fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    startListsPromise = Promise.all([get('data/auffahrten-startpunkte.json'), get('data/anstiege-liste.json'),
      get('data/startorte-wikipedia.json')])
      .then(([points, directory, wiki]) => {
        startLists = { points, towns: directory.auffahrten || {}, wiki };
        return startLists;
      });
  }
  return startListsPromise;
}

// Vorab berechnete Auffahrten (data/auffahrten.json, gebaut mit auffahrten-bauen.html): Für Pässe darin
// rechnet die Planung die Auffahrten ab festen Startorten NICHT mehr live mit OpenRouteService, sondern
// nimmt sie aus der Datei. Fehlt ein Pass (oder haben sich seine Startorte seitdem geändert), wird wie
// bisher live gerechnet. Einmal laden, dann im Speicher.
let precomputedPromise = null;
let precomputed = null;
export function loadPrecomputedSides() {
  if (!precomputedPromise) {
    precomputedPromise = fetch('data/auffahrten.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((data) => {
        precomputed = data?.format === 'col-auffahrten' ? data : { passes: {} };
        return precomputed;
      });
  }
  return precomputedPromise;
}

// Alle festen Startorte eines Passes, wie knownStartSides sie benutzt (oder null).
// Ergebnis: { points: [{ name, lat, lon, ueber }], towns: [Name], source: 'directory' | 'wikipedia' | null }
export function knownStartsOf(lists, qid) {
  if (!qid || qid === '_hinweis') return null;
  const points = lists.points[qid] || [];
  let towns = lists.towns[qid] || null;
  let source = towns ? 'directory' : null;
  if (!towns) {
    towns = wikiTowns(lists, qid);
    if (towns) source = 'wikipedia';
  }
  if (!points.length && !towns?.length) return null;
  return { points, towns: towns || [], source };
}

// „Fingerabdruck“ der Startorte eines Passes: steht in data/auffahrten.json bei jedem Pass. Ändern sich die
// Startorte später (z. B. neuer Punkt in auffahrten-startpunkte.json), passt er nicht mehr → live rechnen.
export function startsFingerprint(lists, qid) {
  const starts = knownStartsOf(lists, qid);
  if (!starts) return '';
  return JSON.stringify([starts.points.map((p) => [p.name, p.lat, p.lon, p.ueber || []]), starts.source, starts.towns]);
}

// Auffahrten eines Passes aus data/auffahrten.json (Kopie) oder null, wenn er dort nicht (aktuell) steht
function precomputedSidesFor(climb, bikeType) {
  const qid = climb.quaeldichId;
  const entry = qid && precomputed?.passes?.[qid];
  const forBike = entry?.[bikeType];
  if (!forBike || !Array.isArray(forBike.sides) || !startLists) return null;
  if (entry.starts !== startsFingerprint(startLists, qid)) return null;
  // Name und id kommen immer vom Anstieg aus der Suche
  return forBike.sides.map((s) => ({ ...JSON.parse(JSON.stringify(s)), id: climb.id, osmId: climb.osmId ?? null, name: climb.name }));
}

// Wikipedia-Talorte eines Passes aus der Datei (ohne „eher kein Talort“; unsichere Zuordnungen nur auf Wunsch)
function wikiTowns(lists, qid) {
  const entry = qid && qid !== '_hinweis' ? lists.wiki[qid] : null;
  if (!entry || (entry.pruefen && !CLIMB_SIDES.useUncheckedWikipedia)) return null;
  const names = entry.auffahrten.filter((a) => !a.keinOrt).map((a) => a.ort);
  return names.length ? names : null;
}

// Gibt es für diesen Anstieg feste Startorte? (Nur dann bietet die App „Andere Auffahrten“ an.)
// Vor dem Laden der Listen (loadStartLists) immer false.
export function hasKnownStarts(climb) {
  if (CLIMB_SIDES.guessDirections) return true;
  const qid = climb?.quaeldichId;
  if (!startLists || !qid) return false;
  return Boolean(startLists.points[qid]?.length || startLists.towns[qid]?.length || wikiTowns(startLists, qid));
}

// Auffahrten ab festen Startpunkten messen. Reihenfolge der Quellen:
// 1. eigene Liste: genauer Punkt (+ Punkte auf der Straße); der Anstieg beginnt genau dort (fromStart)
// 2. Talorte aus der Verzeichnis-Liste, sonst aus data/startorte-wikipedia.json (Wikipedia-Infobox ORT1, ORT2 …),
//    live aus Wikipedia nur mit CLIMB_SIDES.useWikipediaLive: Ort per Ortssuche,
//    dann die ganze Auffahrt wie bei der Suche (Fuß wird verfeinert, Ortsmitte liegt oft im flachen Tal)
// Gleiche Straße zweimal (z. B. Talort = eigener Startpunkt) zählt einmal (der erste bleibt).
// strict (Bauseite auffahrten-bauen.html): Jeder Fehler außer „keine Route“ (404) bzw. „Ort nicht gefunden“
// bricht ab, damit keine Auffahrt still fehlt, nur weil der Dienst gerade nicht antwortete.
// notes (optional): Liste, in die Bemerkungen geschrieben werden (Ort nicht gefunden, keine Route …).
export async function knownStartSides(config, climb, bike, onProgress, { strict = false, notes = null } = {}) {
  const lists = await loadStartLists();
  const { points, towns } = lists;
  const qid = climb.quaeldichId;
  const note = (text) => { if (notes) notes.push(text); };
  const result = [];
  const add = (side) => {
    if (!side) return;
    if (result.some((s) => sameRoad(s, side))) note(`ab ${side.footPlace}: gleiche Straße wie eine andere Auffahrt`);
    else result.push(side);
  };

  for (const p of (qid && points[qid]) || []) {
    onProgress(`Miss Auffahrt ab ${p.name} …`);
    const via = (p.ueber || []).map(([lat, lon]) => ({ lat, lon }));
    const side = await measureFrom(config, climb, { lat: p.lat, lon: p.lon }, bike, null, via, { fromStart: true }, strict);
    if (side) add(Object.assign(side, { footPlace: p.name, startSource: 'list' }));
    else note(`ab ${p.name}: keine Auffahrt messbar`);
  }

  let names = (qid && towns[qid]) || null;
  let source = 'directory';
  if (!names) {
    names = wikiTowns(lists, qid);
    source = 'wikipedia';
  }
  if (!names && CLIMB_SIDES.useWikipediaLive && !strict) {
    const wiki = await passValleyTowns(climb.name, { lat: climb.lat, lon: climb.lon }).catch(() => null);
    names = wiki?.towns || null;
    source = 'wikipedia';
  }
  for (const name of names || []) {
    onProgress(`Miss Auffahrt ab ${name} (Talort${source === 'wikipedia' ? ' laut Wikipedia' : ''}) …`);
    let place = null;
    try {
      const places = await searchPlaces(config, name, { lat: climb.lat, lon: climb.lon });
      place = places.find((pl) => distanceM(pl.lat, pl.lon, climb.lat, climb.lon) <= CLIMB_SIDES.maxTownDistanceKm * 1000);
    } catch (error) {
      // Schlüssel abgelehnt oder Kontingent erschöpft betrifft alles Weitere → abbrechen
      if (error.status === 401 || error.status === 403 || error.status === 429 || strict) throw error;
    }
    if (!place) { // Ort nicht (nahe genug) gefunden → diese Auffahrt fehlt einfach
      note(`${name}: Ort nicht innerhalb von ${CLIMB_SIDES.maxTownDistanceKm} km gefunden`);
      continue;
    }
    const side = await measureFrom(config, climb, place, bike, null, [], { ignoreDips: true }, strict);
    if (side) add(Object.assign(side, { footPlace: name.split(',')[0].trim(), startSource: source }));
    else note(`ab ${name}: keine Auffahrt messbar (keine Route, zu flach oder zu klein)`);
  }
  return result;
}

// Höhenmeter, die a auf Straßenstücken sammelt, die nicht auf der Linie von b liegen
function hasOwnClimb(a, b) {
  const tol = CLIMB_SIDES.sameRoadShareToleranceM;
  const own = a.line.map(([lat, lon]) => !b.line.some(([la, lo]) => distanceM(lat, lon, la, lo) <= tol));
  let gain = 0;
  for (let i = 1; i < a.line.length; i++) {
    if (own[i] && own[i - 1]) gain += Math.max(0, a.line[i][2] - a.line[i - 1][2]);
  }
  return gain >= CLIMB_SIDES.minOwnGainM && gain >= CLIMB_SIDES.minOwnGainShare * a.gainM;
}

// Ist Variante a besser als die gleiche Auffahrt b? Rennrad: asphaltiert zuerst; dann mehr Höhenmeter
// (vollständiger, z. B. Kühtai ab Oetz statt erst ab Ochsengarten).
function isBetter(a, b, bike) {
  if (bike.pavedOnly) {
    const pa = isRoadBikeSurface(a.surface);
    const pb = isRoadBikeSurface(b.surface);
    if (pa !== pb) return pa;
  }
  return a.gainM > b.gainM;
}

// Kleines Rechteck (GeoJSON-Ring) um einen Punkt, halbe Kantenlänge halfM
function boxAround(lat, lon, halfM) {
  const dLat = halfM / 111320;
  const dLon = halfM / (111320 * Math.cos((lat * Math.PI) / 180));
  return [[[lon - dLon, lat - dLat], [lon + dLon, lat - dLat], [lon + dLon, lat + dLat], [lon - dLon, lat + dLat], [lon - dLon, lat - dLat]]];
}

// Sperrstelle für eine gefundene Auffahrt: ein Punkt im unteren/mittleren Teil ihrer Linie, der nicht
// auf einer anderen bekannten Auffahrt liegt (gemeinsame Gipfelstraßen bleiben frei).
function blockPoint(side, others) {
  const n = side.line.length;
  for (const share of CLIMB_SIDES.blockAtShares) {
    const [lat, lon] = side.line[Math.min(n - 1, Math.round(share * (n - 1)))];
    const shared = others.some((o) => o !== side
      && o.line.some(([la, lo]) => distanceM(lat, lon, la, lo) <= CLIMB_SIDES.blockKeepFreeM));
    if (!shared) return { lat, lon };
  }
  return null;
}

// Auffahrt aus einem Ausgangspunkt messen (oder null). avoid: GeoJSON-MultiPolygon gesperrter Stellen
// strict: nur „keine Route“ (404) ergibt null, jeder andere Fehler wird weitergegeben (Bauseite)
async function measureFrom(config, climb, origin, bike, avoid = null, via = [], segmentOptions = { ignoreDips: true }, strict = false) {
  const pass = { id: climb.id, osmId: climb.osmId ?? null, name: climb.name, lat: climb.lat, lon: climb.lon };
  let route;
  try {
    // Ausgangspunkt liegt irgendwo im Gelände → auf die nächste Straße „einrasten“ lassen (-1 = beliebig weit)
    route = await routeWithElevation(config, [{ ...origin, snapRadiusM: -1 }, ...via, { lat: climb.lat, lon: climb.lon }],
      bike.orsProfile, { avoidPolygons: avoid });
  } catch (error) {
    if (error.status === 401 || error.status === 403 || error.status === 429) throw error;
    if (strict && error.status !== 404) throw error;
    return null; // aus dieser Richtung keine Route
  }
  // etwas mehr Gegengefälle erlauben (CLIMB_SIDES.dipToleranceM), danach wieder zurückstellen
  const savedDip = CLIMB_DETECTION.dipToleranceM;
  CLIMB_DETECTION.dipToleranceM = CLIMB_SIDES.dipToleranceM;
  let result;
  try {
    result = analyseApproach(pass, route, bike, segmentOptions);
  } finally {
    CLIMB_DETECTION.dipToleranceM = savedDip;
  }
  return result.skip ? null : result;
}

// Alle Auffahrten eines Anstiegs. climb = Anstieg aus der Suche (wird Auffahrt 1: „deine Anfahrt“).
// Ergebnis: Liste von Auffahrten (gleiche Felder wie ein Anstieg) mit sideLabel, color, isSearchSide.
//
// Runde 1: aus jeder Himmelsrichtung die Straße, die der Routenplaner bevorzugt.
// Weitere Runden: die schon gefundenen Auffahrten werden an einer Stelle unten gesperrt
// (avoid_polygons) und dieselben Richtungen noch einmal gefragt – so kommen auch kleinere Straßen
// heraus, die der Routenplaner sonst nie wählt (z. B. Hoher Peißenberg von Peißenberg durch den Wald).
export async function findClimbSides(config, climb, bikeType = DEFAULT_BIKE_TYPE, onProgress = () => {}) {
  const bike = BIKE_TYPES[bikeType] || BIKE_TYPES[DEFAULT_BIKE_TYPE];
  const bikeKey = bikeType === 'road' ? '' : `${bikeType}:`;
  const cacheKey = `sides:v11:${bikeKey}${climb.id}:${climb.lat.toFixed(4)},${climb.lon.toFixed(4)}`;
  // Zuerst die vorab berechnete Datei (ohne Anfragen an OpenRouteService), dann der Zwischenspeicher
  await Promise.all([loadStartLists(), loadPrecomputedSides()]);
  let found = CLIMB_SIDES.guessDirections ? null : precomputedSidesFor(climb, bikeType);
  if (!found) found = readCache(cacheKey);

  if (!found) {
    // Zuerst die festen Startpunkte (eigene Liste, Talorte aus Verzeichnis-Liste oder Wikipedia)
    found = await knownStartSides(config, climb, bike, onProgress);
    // Raten aus Himmelsrichtungen nur noch per Schalter (CLIMB_SIDES.guessDirections)
    const steps = CLIMB_SIDES.guessDirections ? CLIMB_SIDES.bearings : [];
    const rounds = CLIMB_SIDES.guessDirections ? 1 + CLIMB_SIDES.blockRounds : 0;
    for (let round = 0; round < rounds; round++) {
      // Sperrstellen: alle bisher bekannten Auffahrten (inkl. der aus der Suche)
      let avoid = null;
      if (round > 0) {
        const known = [climb, ...found];
        const boxes = known.map((s) => blockPoint(s, known)).filter(Boolean)
          .map((p) => boxAround(p.lat, p.lon, CLIMB_SIDES.blockHalfSizeM));
        if (boxes.length === 0) break;
        avoid = { type: 'MultiPolygon', coordinates: boxes };
      }
      let newInRound = 0;
      for (let i = 0; i < steps.length; i++) {
        onProgress(`Suche Auffahrten: Runde ${round + 1} von ${rounds}, Richtung ${i + 1} von ${steps.length} …`);
        let side = await measureFrom(config, climb, pointAt(climb, steps[i], CLIMB_SIDES.distanceKm), bike, avoid);
        // Anstieg beginnt schon am Routenanfang → er ist vermutlich länger: von weiter weg noch einmal
        if (side && side.startDistM < 300) {
          const far = await measureFrom(config, climb, pointAt(climb, steps[i], CLIMB_SIDES.farDistanceKm), bike, avoid);
          if (far) side = far;
        }
        if (!side) continue;
        // Schon bekannt: nur ersetzen, wenn die neue Variante besser ist (asphaltiert, dann vollständiger)
        const same = found.findIndex((f) => sameRoad(f, side));
        if (same >= 0) {
          // feste Startpunkte (startSource) werden nie durch eine gesuchte Variante ersetzt
          if (!found[same].startSource && isBetter(side, found[same], bike)) {
            found[same] = side;
            newInRound++;
          }
          continue;
        }
        found.push(side);
        newInRound++;
      }
      if (newInRound === 0) break; // nichts Neues mehr → fertig
    }
    // Ort am Fuß (nur zur Beschriftung)
    for (const side of found) {
      if (side.startSource) continue; // Name steht schon fest
      const [lat, lon] = side.line[0];
      try {
        const info = await placeInfoAt(config, lat, lon);
        side.footPlace = info?.place || null;
      } catch (error) {
        if (error.status === 401 || error.status === 403) throw error;
        side.footPlace = null;
      }
    }
    writeCache(cacheKey, found);
  }

  // Auffahrt 1 = die aus der Suche (von deinem Start aus); weitere nur, wenn es eine andere Straße ist.
  // Ausnahme: Liegt dein Start schon am Berg (Anstieg beginnt am Routenanfang, z. B. Start in Kühtai), ist
  // „deine Anfahrt“ nur ein Reststück – dann ersetzt sie die vollständige Auffahrt auf derselben Straße.
  const usable = found.filter((side) => !(bike.pavedOnly && !isRoadBikeSurface(side.surface))
    && side.avgGradient >= CLIMB_SIDES.minAvgGradient);
  const startOnClimb = climb.startDistM != null && climb.startDistM < 300;
  const fuller = startOnClimb
    ? usable.filter((s) => sameRoad(climb, s) && s.gainM > climb.gainM).sort((a, b) => b.gainM - a.gainM)[0]
    : null;
  // „Deine Anfahrt“ ist oft nur das obere Teilstück einer Auffahrt (die Erkennung in der Suche stoppt an
  // flachen Stellen und Gegenabfahrten; Auerberg: nur 1,5 km Gipfelstraße ab einer Kreuzung). Gegen sie wird
  // deshalb mit sameAsPiece verglichen – sonst fielen alle Auffahrten weg, die über diese Straße hinaufführen.
  // Gibt es die ganze Auffahrt über deine Straße (führt über approachPoint, deutlich mehr Hm), tritt sie an die
  // Stelle des Teilstücks (Wunsch des Nutzers: Auerberg „deine Anfahrt“ ab Bernbeuren statt 1,5 km ab der
  // Kreuzung).
  // Ein fester Startpunkt auf deiner Straße hat Vorrang (führt über deinen Anfahrtspunkt oder beginnt auf bzw.
  // unter deinem Stück): dann heißt „deine Anfahrt“ z. B. „ab Bernbeuren“ und beginnt genau dort.
  // Rangfolge: 1. führt über deinen Anfahrtspunkt, 2. beginnt auf deinem Stück, 3. dein Fuß liegt auf ihr – das
  // aber nur, wenn sie nicht viel größer ist (sonst wäre dein Stück bloß die gemeinsame Gipfelstraße).
  const rank = (s) => {
    if (viaApproach(s, climb)) return 1;
    if (footOn(s, climb)) return 2;
    if (footOn(climb, s) && s.gainM < CLIMB_SIDES.fullerGainFactor * climb.gainM) return 3;
    return 0;
  };
  // Feste Startorte vorhanden und kein Raten (Entscheidung des Nutzers, 15.12.2026): NUR ganze Auffahrten ab
  // diesen Startorten, nie das abgeschnittene Stück aus der Suche (Piller Höhe: 2,1 km „deine Anfahrt“ statt
  // ganz ab Wenns). Die Auffahrt auf deiner Straße zuerst („deine Anfahrt“); liegt keine darauf, zuerst die,
  // deren Fuß deinem am nächsten liegt. Deine Straße ohne Startort fehlt dann – lieber weglassen als falsch.
  if (!CLIMB_SIDES.guessDirections) {
    const known = [];
    for (const s of usable) if (s.startSource && !known.some((k) => sameRoad(k, s))) known.push(s);
    if (known.length) {
      const [fLat, fLon] = climb.line[0];
      const footDist = (s) => distanceM(fLat, fLon, s.line[0][0], s.line[0][1]);
      const mine = known.filter((s) => rank(s) > 0).sort((a, b) => rank(a) - rank(b) || b.gainM - a.gainM)[0];
      const ordered = mine ? [mine, ...known.filter((s) => s !== mine)] : [...known].sort((a, b) => footDist(a) - footDist(b));
      return decorate(ordered.slice(0, CLIMB_SIDES.maxSides).map((s) => (s === mine
        ? { ...s, isSearchSide: true, extendsSearch: true, wholeAscent: true }
        : { ...s, wholeAscent: true })));
    }
  }
  // Sonst zuerst die ganze Auffahrt genau über deine Straße: gemessen ab approachFarPoint (10 km unterhalb deines
  // Fußes auf deiner Route) – die Suche aus festen Himmelsrichtungen findet diese Straße nicht immer.
  // (Erst hier, damit Pässe mit festen Startorten oben ohne diese Anfrage auskommen.)
  const yours = fuller || startOnClimb || usable.some((s) => s.startSource && viaApproach(s, climb))
    ? null : await wholeAscentFromYourRoute(config, climb, bike, bikeKey);
  const yoursUsable = yours && !(bike.pavedOnly && !isRoadBikeSurface(yours.surface))
    && yours.avgGradient >= CLIMB_SIDES.minAvgGradient
    && yours.gainM >= CLIMB_SIDES.fullerGainFactor * climb.gainM;
  const knownOnYourRoad = fuller ? null : usable
    .filter((s) => s.startSource && s.gainM >= CLIMB_SIDES.knownMinGainShare * climb.gainM && rank(s) > 0)
    .sort((a, b) => rank(a) - rank(b) || b.gainM - a.gainM)[0];
  const extension = fuller ? null : (knownOnYourRoad || (yoursUsable ? yours : null));
  const own = extension
    ? { ...extension, isSearchSide: true, extendsSearch: true, wholeAscent: true }
    : { ...climb, isSearchSide: true };
  const sides = fuller ? [] : [own];
  const rest = fuller ? [fuller, ...usable.filter((s) => s !== fuller)] : usable.filter((s) => s !== extension);
  for (const side of rest) {
    if (sides.length >= CLIMB_SIDES.maxSides) break;
    if (sides.some((s) => (s.isSearchSide && !s.extendsSearch ? sameAsPiece(side, s) : sameRoad(s, side)))) continue;
    sides.push(side);
  }

  return decorate(sides);

  // Anzeige-Felder je Auffahrt (Farbe, Beschriftung, Kategorie) – Name, id, Quellen vom Anstieg
  function decorate(list) {
  return list.map((side, index) => {
    const [lat, lon] = side.line[0];
    const dir = directionWord({ lat: climb.lat, lon: climb.lon }, { lat, lon });
    const category = categoryFor(side.points);
    return {
      ...climb, // id, Name, Nummer, Quellen, Link bleiben gleich
      ...side,
      id: climb.id,
      number: climb.number,
      name: climb.name,
      sources: climb.sources,
      quaeldichId: climb.quaeldichId,
      approachDistanceM: climb.approachDistanceM,
      category,
      categoryRank: categoryRank(category),
      sideIndex: index,
      color: CLIMB_SIDES.colors[index % CLIMB_SIDES.colors.length],
      colorName: CLIMB_SIDES.colorNames[index % CLIMB_SIDES.colorNames.length],
      textColor: index % CLIMB_SIDES.colors.length === 0 ? '#1b2a41' : '#ffffff', // dunkle Schrift auf Gelb
      sideLabel: `${side.isSearchSide ? 'deine Anfahrt' : 'von ' + dir}${side.footPlace ? ` · ab ${side.footPlace}` : (side.isSearchSide ? ` · von ${dir}` : '')}`,
    };
  });
  }
}
