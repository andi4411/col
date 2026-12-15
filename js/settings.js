// ===================================================================
//  EINSTELLUNGEN – hier kannst du Grenzen und Farben einfach ändern.
// ===================================================================

// Radsport-Kategorien.
// Punkte = Länge in Metern × durchschnittliche Steigung in Prozent.
// Reihenfolge: von schwer nach leicht. Die erste passende Zeile gilt.
export const CATEGORIES = [
  { id: 'HC', label: 'HC',     minPoints: 80000, color: '#2b2d42', textColor: '#ffffff' },
  { id: '1',  label: 'Kat. 1', minPoints: 64000, color: '#d9574a', textColor: '#ffffff' },
  { id: '2',  label: 'Kat. 2', minPoints: 32000, color: '#ee9748', textColor: '#1b2a41' },
  { id: '3',  label: 'Kat. 3', minPoints: 16000, color: '#f0c955', textColor: '#1b2a41' },
  { id: '4',  label: 'Kat. 4', minPoints: 8000,  color: '#6cb87a', textColor: '#1b2a41' },
];

// Für Anstiege unter der niedrigsten Grenze
export const NO_CATEGORY = { id: 'none', label: 'ohne Kat.', minPoints: 0, color: '#d9d4c8', textColor: '#1b2a41' };

// Farben für die Steigung pro Kilometer (Design „Tappa“: klare, ruhige Töne, Entscheidung des Nutzers 11.12.2026).
// Gilt jeweils "ab" dem angegebenen Prozentwert.
export const GRADIENT_COLORS = [
  { fromPercent: 10, color: '#2b2d42', label: 'dunkel' },
  { fromPercent: 8,  color: '#d9574a', label: 'rot' },
  { fromPercent: 6,  color: '#ee9748', label: 'orange' },
  { fromPercent: 4,  color: '#f0c955', label: 'gelb' },
  { fromPercent: -Infinity, color: '#6cb87a', label: 'grün' },
];

// Suche nach Anstiegen
export const CLIMB_SEARCH = {
  // Woher die Pässe kommen:
  // - quäldich-Pässelexikon (lokale Datei data/quaeldich-paesse.geojson): immer an
  // - OpenStreetMap (Overpass-Server im Internet): zusätzlich einschalten mit true.
  //   Findet ein paar weitere Pässe, ist aber oft langsam (bis 1 Minute) oder überlastet.
  useOpenStreetMap: false,

  // Suchradius (Luftlinie) = Wunschdistanz × Faktor, begrenzt auf min/max km.
  // Beispiel: 100 km Tour → 35 km Umkreis.
  radiusFactor: 0.35,
  minRadiusKm: 10,
  maxRadiusKm: 80,

  // Höchstens so viele Pässe auswerten (die nächstgelegenen zuerst),
  // damit das Kontingent des Routing-Dienstes geschont wird.
  maxPasses: 40,

  // Pässe aus OpenStreetMap und quäldich, die näher als so viele Meter
  // beieinander liegen, gelten als derselbe Pass
  mergeDistanceM: 400,

  // Endet die Radroute weiter als so viele Meter vom Passpunkt entfernt,
  // ist der Pass nicht mit dem Rennrad erreichbar (z. B. nur Schotterweg)
  maxSnapDistanceM: 250,

  // Pause zwischen zwei Anfragen an OpenRouteService (Millisekunden).
  // Der kostenlose Zugang erlaubt ca. 40 Routing-Anfragen pro Minute.
  delayBetweenRequestsMs: 1600,

  // Welche Straßenarten zählen (OpenStreetMap-Werte für "highway")
  roadTypes: ['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential'],
};

// Rundtour-Planung
export const ROUTE_PLANNING = {
  // So viel Prozent Abweichung von der Wunschdistanz gelten als "passt"
  tolerancePercent: 10,
  // So oft versucht die App höchstens, eine zu kurze Route durch einen
  // Umweg zu verlängern (jeder Versuch = eine Anfrage an OpenRouteService)
  maxExtendAttempts: 4,
  // So oft versucht die App höchstens, ein Stück „hin und zurück auf derselben Straße“
  // durch einen seitlich versetzten Wegpunkt zu ersetzen (je Versuch eine Anfrage)
  maxRepairAttempts: 4,
  // Anstiege werden immer von der Seite gefahren, die in der Liste steht
  // (die App setzt einen Wegpunkt an den Fuß des Anstiegs)
  rideListedSide: true,

  // --- Rundwege statt „hin und zurück“ (Wunsch des Nutzers, 11.12.2026) ---
  // Jeder Meter, der auf derselben Straße hin und zurück gefahren wird, zählt bei der
  // Auswahl so viel wie diese Anzahl Meter Abweichung von der Wunschdistanz.
  doubledPenalty: 3,
  // Kürzere Doppelungen (Kreisverkehr, Kreuzung) werden ignoriert
  ignoreDoubledBelowM: 300,
  // Ein- und Ausfahrt am Startort darf dieselbe Straße sein (Umkreis in Metern)
  allowedStartRadiusM: 1500,
  // Ab so viel doppelt gefahrener Strecke zeigt die App einen Hinweis
  noteDoubledFromM: 500,

  // --- „Andere Route“: bei erneutem Klick eine andere Variante suchen ---
  // Eine Variante gilt als „anders“, wenn höchstens dieser Anteil auf einer früheren Route liegt
  maxSimilarity: 0.75,
  // Eine neue Variante wird nur gezeigt, wenn sie höchstens so viel schlechter ist als die beste
  // Route (Anteil der Wunschdistanz, Doppelungen eingerechnet) – sonst bleibt die beste.
  maxVariantWorsePercent: 15,

  // --- Runde ohne Anstiege (flache Etappe) über die Rundtour-Funktion von OpenRouteService ---
  // So viele Anfragen höchstens, um eine passende Runde zu finden
  maxFlatAttempts: 6,
};

// Fahrzeit-Schätzung (einfaches Modell, bitte an dich anpassen)
export const RIDING_TIME = {
  // Tempo in der Ebene und bei leichtem Auf und Ab
  flatSpeedKmh: 27,
  // Bergauf: Höhenmeter pro Stunde ("VAM"); daraus ergibt sich das Tempo am Berg.
  // Hobby-Fahrer ca. 600–900, gut trainiert 1.000+
  climbingVamMPerH: 650,
  // Ab dieser Steigung gilt ein Abschnitt als "bergauf"
  climbFromPercent: 2,
  // Bergab (ab −3 %)
  descentSpeedKmh: 40,
  descentFromPercent: -3,
  // Warnung, wenn die Schätzung um mehr als so viel Prozent von deiner Zeit abweicht
  warnPercent: 10,
};

// Wie ein Anstieg aus dem Höhenprofil herausgeschnitten wird
export const CLIMB_DETECTION = {
  // Glättung der Höhendaten gegen Ausreißer im Höhenmodell:
  // alle stepM Meter ein Punkt, Höhe gemittelt über windowM Meter
  smoothingStepM: 20,
  smoothingWindowM: 200,
  // Ein Gegenanstieg/eine Abfahrt bis zu so vielen Metern unterbricht den Anstieg nicht
  dipToleranceM: 30,
  // Vom Gipfel rückwärts: Der Anstieg beginnt dort, wo die flatStopLengthM Meter davor
  // weniger als flatStopGradientPercent Steigung haben (flaches Stück = Fuß des Anstiegs).
  // Kleiner Prozentwert → längere Anstiege mit flachen Zwischenstücken; größer → kürzere.
  flatStopLengthM: 1000,
  flatStopGradientPercent: 2,
  // Flache Anfahrt am Anfang wird abgeschnitten, solange die Steigung auf
  // dem folgenden Kilometer unter diesem Wert liegt
  startMinGradientPercent: 3,
  startCheckLengthM: 1000,
  // Maximale Steigung = steilster Abschnitt dieser Länge.
  // Kürzere Abschnitte wären nicht verlässlich: Das Höhenmodell ist an
  // Felswänden und in engen Tälern ungenau (Ausreißer bis 20 % und mehr).
  maxGradientWindowM: 500,
  // Anstiege mit weniger Höhenmetern werden nicht angezeigt
  minGainM: 50,
};

// Farben der Routen in der Ordner-Übersicht (Reihenfolge = Reihenfolge im Ordner, danach wieder von vorn)
export const FOLDER_ROUTE_COLORS = [
  '#2a5590', '#d9574a', '#3f8f5a', '#e08a2e', '#6e4a7e',
  '#2f7a7a', '#8c3b2a', '#6b5135', '#7d7a2e', '#3f3a36',
];

// Anstiege-Verzeichnis (Reiter „Anstiege“): feste Datenbasis data/anstiege.json,
// einmal berechnet mit der Bauseite anstiege-bauen.html (Wunsch des Nutzers, 14.12.2026)
export const ALPINE_BUILD = {
  // Von diesen Himmelsrichtungen (Grad, 0 = Nord) aus wird je Pass eine Radroute zur Passhöhe
  // berechnet; aus jedem Höhenprofil entsteht eine Auffahrt. Gleiche Auffahrten zählen einmal.
  bearings: [0, 60, 120, 180, 240, 300],
  // So weit (Luftlinie) liegt der Startpunkt vom Pass entfernt
  startDistanceKm: 25,
  // Festgelegte Startorte (data/anstiege-liste.json), die weiter (Luftlinie) vom Pass liegen, gelten als
  // falscher Treffer der Ortssuche und werden verworfen
  maxStartDistanceKm: 45,
  // Plausibilität bei festgelegten Startorten: Auffahrten länger als das, mit Umweg (Länge > Faktor × Luftlinie)
  // oder flacher als minAvgGradient % werden verworfen (Beispiel: Mont Cenis ab Susa fuhr 340 km Umweg)
  maxClimbLengthM: 50000,
  maxDetourFactor: 7, // Kehren-Auffahrten: Alpe d'Huez ca. 3 ×, Superbagnères ca. 6 × Luftlinie; echte Umwege (Mont Cenis ab Susa) ca. 19 ×
  minAvgGradient: 3,
  // Zwei Auffahrten mit Fuß-Punkten näher als das gelten als dieselbe
  sameApproachM: 1500,
  // Zwei Auffahrten sind dieselbe Straße, wenn so viel Anteil der kürzeren (0–1) höchstens
  // sameRoadToleranceM Meter neben der längeren liegt (dann bleibt nur die längere)
  sameRoadToleranceM: 300,
  sameRoadShare: 0.6,
  // Flach-Grenze für die ganze Auffahrt vom Tal (in „Planen“: CLIMB_DETECTION, 2 %)
  flatStopGradientPercent: 0,
  // Liegt der Fuß so viele Meter über dem tiefsten Punkt der Route, führte die Route vorher über eine
  // höhere Stelle (anderer Pass, Tunnel-Ausreißer): die Auffahrt wäre unvollständig und wird verworfen
  maxFootAboveRouteMinM: 150,
  // Höhe der Passhöhe im Höhenmodell darf so weit von der quäldich-Höhe abweichen, sonst ist es der falsche Punkt
  maxEleDiffM: 150,
  // Anstiege unter so vielen Höhenmetern kommen nicht ins Verzeichnis
  minGainM: 100,
  // Abstand der Höhenpunkte im gespeicherten Profil (Meter)
  profileStepM: 100,
};

// Abzeichen im Reiter „Anstiege“ (Wunsch des Nutzers, 14.12.2026: Gamification).
// Jedes Abzeichen hat Stufen (tiers): ab so vielen geschafften … gibt es Bronze, Silber, Gold, Platin, Diamant.
// metric: count = Auffahrten · cat:<id> = Auffahrten dieser Kategorie · gain = Summe Höhenmeter ·
//         highTop = Passhöhe ab highTopM · steep = Ø-Steigung ab steepAvgPercent · sides = Pässe von 2+ Seiten ·
//         countries = verschiedene Länder · regions = Regionen komplett (nur Regionen mit mind. regionMinClimbs Auffahrten)
export const CLIMB_BADGES = {
  tierNames: ['Bronze', 'Silber', 'Gold', 'Platin', 'Diamant'],
  tierColors: ['#b0793f', '#9aa6b2', '#d4a72c', '#7fb4c9', '#8f7fd1'],
  highTopM: 2500,
  steepAvgPercent: 9,
  regionMinClimbs: 3,
  list: [
    { id: 'count', title: 'Passsammler', short: 'PÄSSE', metric: 'count', tiers: [1, 10, 25, 50, 100], text: 'geschaffte Auffahrten' },
    { id: 'hc', title: 'Hors Catégorie', short: 'HC', metric: 'cat:HC', tiers: [1, 5, 10], text: 'Auffahrten der Kategorie HC' },
    { id: 'cat1', title: 'Kategorie 1', short: 'KAT 1', metric: 'cat:1', tiers: [1, 5, 10], text: 'Auffahrten der Kategorie 1' },
    { id: 'cat2', title: 'Kategorie 2', short: 'KAT 2', metric: 'cat:2', tiers: [1, 5, 10], text: 'Auffahrten der Kategorie 2' },
    { id: 'cat3', title: 'Kategorie 3', short: 'KAT 3', metric: 'cat:3', tiers: [1, 5, 10], text: 'Auffahrten der Kategorie 3' },
    { id: 'cat4', title: 'Kategorie 4', short: 'KAT 4', metric: 'cat:4', tiers: [1, 5, 10], text: 'Auffahrten der Kategorie 4' },
    { id: 'gain', title: 'Höhenmeter-Sammler', short: 'HM', metric: 'gain', tiers: [5000, 8849, 25000, 50000, 100000], text: 'Höhenmeter (8.849 = Mount Everest)' },
    { id: 'high', title: 'Dach der Alpen', short: '2500+', metric: 'highTop', tiers: [1, 5, 10], text: 'Passhöhen ab 2.500 m' },
    { id: 'steep', title: 'Steilwand', short: 'Ø 9 %', metric: 'steep', tiers: [1, 3, 5, 10], text: 'Auffahrten mit Ø ab 9 %' },
    { id: 'sides', title: 'Von allen Seiten', short: 'SEITEN', metric: 'sides', tiers: [1, 3, 5], text: 'Pässe von zwei oder mehr Seiten' },
    { id: 'countries', title: 'Grenzgänger', short: 'LÄNDER', metric: 'countries', tiers: [2, 4, 6], text: 'Länder' },
    { id: 'regions', title: 'Region komplett', short: 'REGION', metric: 'regions', tiers: [1, 3, 5], text: 'Regionen, in denen alle Auffahrten geschafft sind' },
  ],
};

// Farbe für „geschafft“ (Haken, Karte, Poster)
export const DONE_COLOR = '#2f9e5b';

// Nur Anstiege auf befestigten Straßen (Belag aus OpenStreetMap über OpenRouteService)
export const SURFACE_CHECK = {
  // Anstieg wird ausgeblendet, wenn mehr als so viele Meter unbefestigt sind (Schotter, Erde …)
  maxUnpavedM: 200,
  // Liegt der Schotter nur auf den letzten so vielen Metern vor dem Passpunkt (Straße endet dort),
  // wird der Anstieg nicht ausgeblendet, sondern endet am Ende des Asphalts (z. B. Wallberg).
  maxUnpavedEndM: 500,
  // Auch Wirtschafts-/Forstwege und Pfade (OSM "track"/"path") ausschließen, selbst wenn dort
  // Asphalt eingetragen ist. Entscheidung des Nutzers (11.12.2026): aus (false) – sonst fallen
  // auch asphaltierte Almstraßen wie der Wallberg weg.
  excludeTracks: false,
};

// Radtypen: bestimmen das Routing-Profil von OpenRouteService und ob nur Asphalt erlaubt ist
export const BIKE_TYPES = {
  road: {
    label: 'Rennrad',
    orsProfile: 'cycling-road',    // bevorzugt Asphaltstraßen
    pavedOnly: true,               // Anstiege mit Schotter ausblenden (siehe SURFACE_CHECK)
  },
  gravel: {
    label: 'Gravel',
    orsProfile: 'cycling-regular', // normales Fahrrad: nimmt auch Schotter-, Feld- und Forstwege
    pavedOnly: false,              // Schotter erlaubt
  },
};
export const DEFAULT_BIKE_TYPE = 'road';

// Weitere Auffahrten eines Anstiegs beim Planen (Wunsch des Nutzers, 14.12.2026).
// Auf Klick holt die App Radrouten aus mehreren Himmelsrichtungen zur Passhöhe und misst
// daraus die Auffahrten (gleiches Verfahren wie bei der Suche). Gleiche Straßen zählen einmal.
export const CLIMB_SIDES = {
  bearings: [0, 60, 120, 180, 240, 300], // Himmelsrichtungen (Grad) der Ausgangspunkte
  distanceKm: 10,          // so weit vom Pass entfernt (Luftlinie) beginnt die Route
  farDistanceKm: 20,       // beginnt der Anstieg schon am Routenanfang: noch einmal von weiter weg
  // Kurze Abfahrt vor dem Schlussanstieg erlaubt (z. B. Auerberg von Westen: hoch auf 935 m, 31 m
  // hinab zur Kreuzung, dann zum Gipfel) – sonst bliebe nur das gemeinsame Endstück übrig
  dipToleranceM: 50,
  dipShare: 0.15,              // … oder bis 15 % der Höhenmeter bis zum Gipfel (Kühtai von Haiming: 161 m Abfahrt nach Ochsengarten)
  maxDipM: 250,               // … aber nie mehr als 250 m
  sameRoadToleranceM: 100, // Fuß so nah an der Linie einer anderen Auffahrt = dieselbe Auffahrt
  // … sonst: zwei Auffahrten, wenn jede auf eigener Straße (≥ sameRoadShareToleranceM von der anderen)
  // mindestens minOwnGainM Hm und minOwnGainShare ihrer Höhenmeter sammelt
  sameRoadShareToleranceM: 60,
  minOwnGainM: 50,
  minOwnGainShare: 0.4,
  // Weitersuchen: gefundene Auffahrten unten sperren und dieselben Richtungen erneut fragen
  blockRounds: 2,              // so viele Zusatzrunden höchstens (je bis zu 6–12 Anfragen)
  blockHalfSizeM: 120,         // Sperrfläche: Quadrat mit 240 m Kantenlänge
  blockAtShares: [0.35, 0.25, 0.45, 0.15, 0.55], // wo auf der Auffahrt gesperrt wird (Anteil ab Fuß), der Reihe nach probiert
  blockKeepFreeM: 300,         // nicht sperren, wo eine andere Auffahrt so nah vorbeiführt (gemeinsame Straße)
  maxSides: 6,
  minAvgGradient: 3,           // flacher = lange Anfahrt übers Hochland, keine richtige Auffahrt (wie im Verzeichnis)
  // „Deine Anfahrt“ zählt oft nur das obere Stück (Suche stoppt an Gegenabfahrten). Eine Auffahrt über deine
  // Straße (500 m unterhalb deines Fußes) erscheint trotzdem, wenn sie mind. so viel mal mehr Hm hat.
  fullerGainFactor: 1.5,
  // Fuß einer ganzen Auffahrt feiner setzen (refineWholeAscentFoot in climbs.js): Senke nach einem kleinen
  // Buckel am Fuß (höchstens footDipLiftM bzw. footDipShare der Hm darüber, mind. footDipMinDropM tief) und
  // fast flache Anfahrt (nächste footCheckLengthM Meter unter footMinGradientPercent) zählen nicht mit.
  footDipLiftM: 40,
  footDipShare: 0.15,
  footDipMinDropM: 3,
  footCheckLengthM: 500,
  footMinGradientPercent: 4,
  // Feste Startpunkte (eigene Liste data/auffahrten-startpunkte.json, Talorte aus Verzeichnis-Liste oder Wikipedia):
  // Talort höchstens so weit von der Passhöhe (sonst gleichnamiger Ort woanders); ein fester Startpunkt auf deiner
  // Straße ersetzt „deine Anfahrt“, wenn er mind. diesen Anteil ihrer Höhenmeter hat.
  maxTownDistanceKm: 45,
  // Entscheidung des Nutzers (15.12.2026): „lieber eine Auffahrt weniger, dafür richtig“. Andere Auffahrten gibt es
  // nur noch ab festen Startorten aus Dateien (eigene Liste, Verzeichnis-Liste, data/startorte-wikipedia.json).
  // Hat ein Berg keinen Eintrag, zeigt die App genau einen Anstieg (den vom Startort aus) und keinen Knopf.
  guessDirections: false,      // true = alte Suche aus 6 Himmelsrichtungen + Sperrstellen wieder einschalten
  useWikipediaLive: false,     // true = Talorte zusätzlich live aus Wikipedia holen, wenn kein Eintrag in den Dateien
  useUncheckedWikipedia: false, // true = auch Einträge mit "pruefen": true aus startorte-wikipedia.json nutzen
  knownMinGainShare: 0.8,
  // Farben der Auffahrten (Karte und Liste), in dieser Reihenfolge
  colors: ['#e3b505', '#2a5590', '#2e9e5b', '#1b2a41', '#c2453a', '#8e5bb5'],
  colorNames: ['gelb', 'blau', 'grün', 'schwarz', 'rot', 'lila'],
};
