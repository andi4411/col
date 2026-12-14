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

// Feste Startpunkte: eigene Liste (data/auffahrten-startpunkte.json) und Talorte aus der Liste des
// Anstiege-Verzeichnisses (data/anstiege-liste.json). Einmal laden, dann im Speicher.
let startListsPromise = null;
function loadStartLists() {
  if (!startListsPromise) {
    const get = (url) => fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    startListsPromise = Promise.all([get('data/auffahrten-startpunkte.json'), get('data/anstiege-liste.json')])
      .then(([points, directory]) => ({ points, towns: directory.auffahrten || {} }));
  }
  return startListsPromise;
}

// Auffahrten ab festen Startpunkten messen. Reihenfolge der Quellen:
// 1. eigene Liste: genauer Punkt (+ Punkte auf der Straße); der Anstieg beginnt genau dort (fromStart)
// 2. Talorte aus der Verzeichnis-Liste, sonst aus der Wikipedia-Infobox (ORT1, ORT2 …): Ort per Ortssuche,
//    dann die ganze Auffahrt wie bei der Suche (Fuß wird verfeinert, Ortsmitte liegt oft im flachen Tal)
// Gleiche Straße zweimal (z. B. Talort = eigener Startpunkt) zählt einmal (der erste bleibt).
async function knownStartSides(config, climb, bike, onProgress) {
  const { points, towns } = await loadStartLists();
  const qid = climb.quaeldichId;
  const result = [];
  const add = (side) => {
    if (side && !result.some((s) => sameRoad(s, side))) result.push(side);
  };

  for (const p of (qid && points[qid]) || []) {
    onProgress(`Miss Auffahrt ab ${p.name} …`);
    const via = (p.ueber || []).map(([lat, lon]) => ({ lat, lon }));
    const side = await measureFrom(config, climb, { lat: p.lat, lon: p.lon }, bike, null, via, { fromStart: true });
    if (side) add(Object.assign(side, { footPlace: p.name, startSource: 'list' }));
  }

  let names = (qid && towns[qid]) || null;
  let source = 'directory';
  if (!names) {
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
      if (error.status === 401 || error.status === 403) throw error;
    }
    if (!place) continue; // Ort nicht (nahe genug) gefunden → diese Auffahrt fehlt einfach
    const side = await measureFrom(config, climb, place, bike);
    if (side) add(Object.assign(side, { footPlace: name.split(',')[0].trim(), startSource: source }));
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
async function measureFrom(config, climb, origin, bike, avoid = null, via = [], segmentOptions = { ignoreDips: true }) {
  const pass = { id: climb.id, osmId: climb.osmId ?? null, name: climb.name, lat: climb.lat, lon: climb.lon };
  let route;
  try {
    // Ausgangspunkt liegt irgendwo im Gelände → auf die nächste Straße „einrasten“ lassen (-1 = beliebig weit)
    route = await routeWithElevation(config, [{ ...origin, snapRadiusM: -1 }, ...via, { lat: climb.lat, lon: climb.lon }],
      bike.orsProfile, { avoidPolygons: avoid });
  } catch (error) {
    if (error.status === 401 || error.status === 403 || error.status === 429) throw error;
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
  const cacheKey = `sides:v10:${bikeKey}${climb.id}:${climb.lat.toFixed(4)},${climb.lon.toFixed(4)}`;
  let found = readCache(cacheKey);

  if (!found) {
    // Zuerst die festen Startpunkte (eigene Liste, Talorte aus Verzeichnis-Liste oder Wikipedia)
    found = await knownStartSides(config, climb, bike, onProgress);
    const steps = CLIMB_SIDES.bearings;
    const rounds = 1 + CLIMB_SIDES.blockRounds;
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
  // Zuerst die ganze Auffahrt genau über deine Straße: gemessen ab approachFarPoint (10 km unterhalb deines
  // Fußes auf deiner Route) – die Suche aus festen Himmelsrichtungen findet diese Straße nicht immer.
  const yours = fuller || startOnClimb || usable.some((s) => s.startSource && viaApproach(s, climb))
    ? null : await wholeAscentFromYourRoute(config, climb, bike, bikeKey);
  const yoursUsable = yours && !(bike.pavedOnly && !isRoadBikeSurface(yours.surface))
    && yours.avgGradient >= CLIMB_SIDES.minAvgGradient
    && yours.gainM >= CLIMB_SIDES.fullerGainFactor * climb.gainM;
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

  return sides.map((side, index) => {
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
