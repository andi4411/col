# COL (früher „Rennrad-Roadbook“)

**Name der App: COL** (französisch für Pass; Entscheidung des Nutzers, 11.12.2026). Der Projektordner heißt weiter `Rennrad-Roadbook`. Datenbankname `rennrad-roadbook` und Sicherungsformat `rennrad-roadbook-sicherung` bleiben absichtlich unverändert, damit gespeicherte Daten und alte Sicherungen weiter funktionieren.

Untertitel in der Kopfzeile: „It’s all about uphill“ (Wunsch des Nutzers, 14.12.2026).

Ein Planer für Rennrad-Touren rund um Anstiege, der im Browser läuft (später auch gut auf dem Handy).

---

## Hinweise für Claude (Arbeitsweise)

- Der Nutzer hat **noch nie programmiert**. Alles in einfachen Worten erklären, Fachbegriffe kurz übersetzen.
- **Vor großen Entscheidungen fragen** (neue Bibliothek, Änderung am Aufbau, Datenmodell, Kosten, Konten).
- Sprache im Gespräch und in der App: **Deutsch**. Code-Namen (Variablen, Funktionen) auf Englisch, Kommentare auf Deutsch.
- In kleinen Schritten bauen. Nach jedem **funktionierenden** Schritt: zeigen, wie man es testet, und dann einen Git-Commit machen.
- **Niemals Routen, Höhenwerte, Steigungen oder Regionstexte erfinden.** Alle Zahlen kommen aus echten Daten (OpenRouteService, Overpass/OpenStreetMap, Höhendienst). Wenn ein Dienst nichts liefert, zeigt die App eine ehrliche Fehlermeldung statt eines Ersatzwerts. Abgeleitete Werte (z. B. Kategorie, geschätzte Fahrzeit) sind erlaubt, wenn sie aus echten Daten berechnet und als Berechnung/Schätzung gekennzeichnet sind.
- Der API-Schlüssel steht nur in `js/config.js`. Diese Datei ist in `.gitignore` und darf **nie** committet oder in Antworten zitiert werden.

---

## Ablauf für den Nutzer

1. Startort eingeben (Suche oder Klick auf die Karte).
2. Fahrrad wählen: Rennrad (nur Asphalt) oder Gravel (auch Schotter).
2b. Gewünschte Distanz in km eingeben (Pflicht) und optional eine Zeit (Kann-Feld).
3. Die App sucht Anstiege und Pässe in der Umgebung und zeigt sie mit Radsport-Kategorie an: Kat. 4, Kat. 3, Kat. 2, Kat. 1, HC. Zu jedem Anstieg: Länge, Höhenmeter, durchschnittliche und maximale Steigung.
4. Anstiege anhaken, die man fahren will, dann „Route planen“.
5. Die App berechnet eine Rundtour über diese Anstiege, möglichst nah an der Wunschdistanz.
6. Ergebnisseite im Stil eines Roadbooks (Tour de France / Giro):
   - oben eine zoombare Karte mit der Route und nummerierten Anstiegen
   - Kennzahlen: Distanz, Höhenmeter, Anzahl Anstiege, geschätzte Fahrzeit
   - Höhenprofil, Anstiege farbig markiert und mit Kategorie beschriftet
   - für jeden Anstieg eine Karte mit Steigung pro Kilometer in Farben (grün, gelb, orange, rot, schwarz – je steiler)
   - kurzer Text zur Region (wofür sie bekannt ist), im Roadbook-Ton
7. Route als GPX-Datei herunterladen (Garmin, Wahoo usw.).
8. Routen speichern und benennen (z. B. „München Ausfahrt 1“).
9. Ordner anlegen (z. B. „Radtraining Mallorca 2026“):
   - Eine Route kann in mehreren Ordnern liegen, ohne kopiert zu werden.
   - Ordner-Übersicht: Gesamtkilometer, Gesamthöhenmeter, Anzahl Anstiege, alle Routen zusammen auf einer Karte.
   - Routen im Ordner Tagen zuordnen (Tag 1, Tag 2 …).
   - Alle GPX eines Ordners auf einmal herunterladen.

---

## Technik-Entscheidungen

### Grundaufbau: „Statische Web-App“ ohne Build-Schritt
- Nur **HTML, CSS und JavaScript** – keine Frameworks (kein React o. Ä.), kein Kompilieren.
- Bibliotheken werden per `<script>`-Link aus einem CDN geladen (nichts installieren).
- Die App spricht **direkt aus dem Browser** mit den Diensten (OpenRouteService, Overpass). Es gibt (vorerst) keinen eigenen Server.
- Zum Starten braucht man einen **kleinen lokalen Webserver**, weil Browser JavaScript-Module nicht direkt aus einer Datei (`file://`) laden. Auf dem Rechner sind weder Node.js noch Python installiert, deshalb gibt es einen eigenen Mini-Server in PowerShell (nichts zu installieren):
  - `start.cmd` – Doppelklick startet den Server und öffnet `http://localhost:8080/`.
  - `start.ps1` – der eigentliche Server (nur localhost, liefert nur Dateien aus diesem Ordner, nie `.git`). Muss als UTF-8 **mit BOM** gespeichert bleiben (Umlaute in Windows PowerShell 5.1).
  - `.claude/launch.json` – Eintrag „roadbook“ für die Vorschau in Claude.
- Mobil: responsives Layout (CSS) von Anfang an, „Mobile first“.

### Bibliotheken (geplant)
| Zweck | Bibliothek | Hinweis |
|---|---|---|
| Karte | **Leaflet** + OpenStreetMap-Kacheln | Namensnennung „© OpenStreetMap-Mitwirkende“ einblenden |
| Höhenprofil | **Chart.js** (oder eigenes SVG) | vor Einbau mit Nutzer entscheiden |
| ZIP für „alle GPX eines Ordners“ | **JSZip 3.10.1** (unpkg, mit SRI-Hash) | eingebaut in Schritt 10–12 |

### Externe Dienste
Alle Adressen stehen zentral in `js/config.js` (bzw. `js/config.example.js`), damit man sie leicht ändern kann.

**OpenRouteService (HeiGIT)** – Routing, Höhen, Ortssuche
- Die alte Adresse `api.openrouteservice.org` ist seit 24.11.2026 abgeschaltet. Neue Basis: `https://api.heigit.org/openrouteservice` (der Teil `/openrouteservice` ist Pflicht, sonst 404).
- Routing: `POST https://api.heigit.org/openrouteservice/v2/directions/cycling-road/geojson`
  - Body u. a.: `coordinates` (Liste `[lon, lat]`), `elevation: true` → jede Koordinate hat als 3. Wert die Höhe in Metern.
  - **Header `Accept: application/geo+json` nötig** – mit nur `application/json` kommt Fehler 406 („response format not supported“). (Getestet 11.12.2026.)
- Ortssuche (Geocoding, Pelias): `https://api.heigit.org/pelias/v1/search` bzw. `/reverse`. Schlüssel im Header `Authorization` funktioniert. (Getestet.)
- Höhen kommen aus der Routing-Antwort (`elevation: true`); ein eigener Höhendienst wird bisher nicht gebraucht. Der Elevation-Endpunkt unter api.heigit.org sendet keine CORS-Header (aus dem Browser nicht nutzbar, Stand 11.12.2026).
- Schlüssel: kostenlos über `account.heigit.org`. Wird im Header `Authorization` mitgeschickt. Kontingent: ca. 2.000 Routing-Anfragen/Tag, 40/Minute → Pause zwischen Anfragen + Zwischenspeicher (`js/storage/cache.js`).
- **Achtung beim Testen:** Ein bereits geöffneter Browser-Tab behält das alte `config.js` im Speicher – nach Änderungen am Schlüssel Seite neu laden.
- Vor jedem neuen Endpunkt die aktuelle Doku prüfen (openrouteservice.org / HeiGIT-Forum).

**Overpass API** – Pässe und Anstiege aus OpenStreetMap
- Server (in `js/loadConfig.js`, der Reihe nach probiert): `overpass-api.de`, Ausweich `maps.mail.ru`. Kein Schlüssel. Die öffentlichen Server sind oft überlastet (Antwortzeit bis > 30 s, 429/504) → Zeitgrenze 60 s, Ausweich-Server, Ergebnis 1 Tag im Zwischenspeicher. `overpass.kumi.systems` liefert derzeit HTML statt JSON (nicht nutzen).
- Gesucht: Knoten mit `mountain_pass=yes`, die auf einer Straße (`highway` = trunk … residential, nicht `bicycle=no`) liegen.

**Entscheidung des Nutzers (11.12.2026): Pässe standardmäßig NUR aus quäldich.** OpenStreetMap/Overpass ist abgeschaltet (`CLIMB_SEARCH.useOpenStreetMap: false` in `js/settings.js`), weil die Overpass-Server oft langsam/überlastet waren und OSM viele für Rennräder unbrauchbare „Pässe“ liefert. Der Code für OSM bleibt erhalten und kann mit `true` wieder eingeschaltet werden. Gemessen Bad Tölz/100 km: neue Suche ~27 s (nur OpenRouteService, 18 Pässe × 1,6 s), Wiederholung 0 s (Zwischenspeicher, inkl. endgültiger 404-Antworten).

**quäldich-Pässelexikon** – Haupt-Pass-Quelle (seit 11.12.2026)
- Datei `data/quaeldich-paesse.geojson` (9.349 Pässe: `name`, `ele`, `TextID`, Punkt). Lizenz **ODbL 1.0**, Quelle laut https://www.quaeldich.de/impressum/.
- Pflicht: Quellenangabe „quaeldich.de“ mit Link (steht in der Karten-Attribution). Deeplinks `https://www.quaeldich.de/paesse/<TextID>/` sind ausdrücklich erwünscht.
- **Nur diese Grunddaten nutzen.** Texte, Bilder, Profile, Steigungswerte usw. sind urheberrechtlich geschützt; Text- und Data-Mining ist ausdrücklich vorbehalten → niemals Seiten von quaeldich.de auslesen.
- quaeldich.de blockiert automatische Downloads (403) und erlaubt kein CORS → Datei liegt lokal. Aktualisieren: Nutzer lädt https://www.quaeldich.de/common/js/paesse_geojson.php?license=odbl im eigenen Browser herunter und ersetzt die Datei.
- Wird die App/Daten einmal veröffentlicht: ODbL verlangt Weitergabe der (abgeleiteten) Pass-Datenbank unter ODbL.
- Zusammenführen mit OSM: Pässe < 400 m auseinander = derselbe Pass (quäldich-Name + Link). Gemessen: gleiche Pässe liegen 12–141 m auseinander.
- Fällt eine Quelle aus (z. B. Overpass überlastet), läuft die Suche mit der anderen weiter und zeigt einen Hinweis.
- Viele quäldich-Pässe sind Almen/Sackgassen. Endet die Radroute > 250 m vom Passpunkt, gilt der Pass als „nicht per Rennrad erreichbar“.

**Wie ein Anstieg berechnet wird** (`js/logic/climbs.js`, Parameter in `js/settings.js`)
1. OSM/quäldich liefern den **Passpunkt**, nicht den Anstieg. Für jeden Pass (max. 40, die nächsten zuerst) holt ORS die echte Radroute **vom Startort zur Passhöhe** mit Höhen.
2. Höhenprofil glätten (alle 20 m ein Punkt, Mittel über 200 m) – das Höhenmodell hat Ausreißer (z. B. +40 m auf 74 m an Felswänden am Kochelsee).
3. Von der Passhöhe rückwärts: höchstens bis zum tiefsten Punkt (Gegenanstiege < 30 m toleriert), aber **Stopp am ersten flachen Kilometer** – liegt vor einer Stelle 1 km mit < 2 % (`flatStopLengthM`/`flatStopGradientPercent`), beginnt dort der Anstieg (Fuß = tiefster Punkt ab dort). Geprüft wird erst ab 30 m unter dem Gipfel (flache Gipfelplateaus). Danach flache Anfahrt am Fuß abschneiden, bis der nächste Kilometer ≥ 3 % hat.
   - Fehler bis 11.12.2026 (vom Nutzer gemeldet): Es wurde nur von vorn abgeschnitten → ein steilerer erster km (z. B. raus aus dem Lechtal) machte die ganze wellige Anfahrt zum „Anstieg“ (Auerberg ab Schongau 17,0 km/Ø 2,1 %). Jetzt: Auerberg 3,2 km/253 Hm/Ø 7,8 %, Hoher Peißenberg 2,7 km/200 Hm/Ø 7,3 %. 3 % statt 2 % wäre zu streng (Kesselberg würde am flacheren Mittelstück zerschnitten).
   - Gespeicherte Routen werden beim Öffnen mit dem aktuellen Verfahren neu vermessen (`locateClimbsOnRoute`). Zwischenspeicher-Schlüssel der Anstiege siehe unten (`climb:v9:…`).
4. Länge, Höhenmeter (Fuß → Passhöhe), Ø-Steigung, **max. Steigung = steilster 500-m-Abschnitt** (kürzer ist mit diesen Höhendaten unzuverlässig), Steigung pro km, Kategorie.
5. Weggelassen: < 50 Hm von dieser Seite; Pass weiter als Wunschdistanz/2 entfernt; keine Radroute; **nicht asphaltiert**.

**Radtyp Rennrad / Gravel (Wunsch des Nutzers, 11.12.2026)** – `BIKE_TYPES` in `settings.js`
- Formular: 1. Startort, **2. Fahrrad** (Rennrad | Gravel, Standard Rennrad), 3. Umfang, 4. Anstiege wählen. Radtyp wechseln verwirft gefundene Anstiege und die frisch geplante Route; während der Suche gesperrt.
- **Rennrad:** ORS-Profil `cycling-road`, Anstiege mit Schotter ausgeblendet (Regeln unten). Bleiben auf der Runde trotzdem Schotterstücke (ORS kennt kein hartes „nur Asphalt“), erscheint eine Warnung.
- **Gravel:** ORS-Profil `cycling-regular` (nimmt auch Schotter-, Feld- und Forstwege; `cycling-mountain` sucht Schotter gezielt → zu viel). Keine Belagsfilterung, Liste zeigt „davon x km Schotter/unbefestigt“, Rundtour zeigt die unbefestigten km als Info.
- Getestet (Schongau, 120 km): Gravel 19 Anstiege inkl. Kenzenhütte (1,6 km Schotter), Runde über Kenzenhütte 128,7 km, davon 15,7 km unbefestigt. Rennrad 16 Anstiege, 4 ausgeblendet.
- Zwischenspeicher: Rennrad `climb:v9:<pass>…`, Gravel `climb:v9:gravel:<pass>…`. Gespeicherte Routen haben `bikeType` (fehlt bei alten = Rennrad); Anzeige „Rennrad · 121,9 km …“.

**Nur Asphalt beim Rennrad (Wunsch des Nutzers, 11.12.2026)** – `js/logic/surface.js`, Einstellungen `SURFACE_CHECK` in `settings.js`
- ORS-Anfrage mit `extra_info: ['surface', 'waytype']` → Abschnitte `[vonIndex, bisIndex, Code]` (Daten aus OSM). Unbefestigt = Codes 2, 8–13, 15–18 (unbefestigt, Schotter, Erde, Naturboden, Sand, Gras …); 0 = unbekannt (zählt nicht als Schotter).
- Anstieg wird ausgeblendet, wenn auf ihm > 200 m unbefestigt sind (`maxUnpavedM`). Ausnahme: Schotter nur auf den letzten ≤ 500 m vor dem Passpunkt (`maxUnpavedEndM`, Straße endet dort) → Anstieg endet am Asphaltende, Marker/Wegpunkt dort (`pavedEndCutM`, Hinweis in der Liste ab 50 m). Beispiel Wallberg: Asphalt bis 1.457 m, letzte 477 m Schotter → 7,3 km/675 Hm statt ausgeblendet.
- **Entscheidung des Nutzers: nur der eingetragene Belag zählt** (`excludeTracks: false`). Forst-/Wirtschaftswege (OSM `track`) mit eingetragenem Asphalt bleiben drin – sonst fielen auch Wallberg, Gindelalm usw. weg. Folge: Drehhütte bleibt (in OSM als Asphalt-Wirtschaftsweg eingetragen), obwohl der Nutzer sie für unbefestigt hält. Mit `excludeTracks: true` fiele sie raus.
- Rundtour: Hinweis „x km nicht asphaltiert“, wenn die ganze Runde Schotterstücke enthält (`plan.unpavedM`).
- Test 120 km: Schongau → 4 ausgeblendet (Kenzenhütte, Buchenbergalm, Kappeler Alp, Sportheim Böck), Buronhütte endet am Asphaltende; Bad Tölz → keiner ausgeblendet, Wallberg gekürzt. Runde Bad Tölz über Wallberg + Kesselberg: 127,7 km, 0 m Schotter.
- Zwischenspeicher-Schlüssel der Anstiege jetzt `climb:v9:…`.
- Der Anstieg gilt **von der Seite, aus der man vom Start kommt**. Die andere Seite eines Passes wird (noch) nicht berechnet – bei der Routenplanung (Schritt 5) beachten.
- Testregion Bad Tölz, 120 km (11.12.2026, neues Verfahren): 20 Anstiege, u. a. Wallberg 7,8 km/707 Hm/Ø 9,1 % (Kat. 1), Spitzingsattel 4,2 km/361 Hm/Ø 8,7 % (Kat. 2), Kesselberg 4,6 km/247 Hm/Ø 5,4 % (Kat. 3), Achenpass 3,0 km/115 Hm/Ø 3,8 % (Kat. 4).
- Testregion Schongau, 60 km: Auerberg 3,2 km/253 Hm/Ø 7,8 %, Hoher Peißenberg 2,7 km/200 Hm/Ø 7,3 % (beide Kat. 3).

**Regionstext (Roadbook)** – Quelle: deutschsprachige Wikipedia (Entscheidung des Nutzers)
- `js/api/wikipedia.js`: `https://de.wikipedia.org/w/api.php` mit `origin=*` (CORS funktioniert), `generator=search` + `prop=coordinates|extracts|info`. Ein Artikel zählt nur, wenn der **Titel den Namen enthält** UND seine **Koordinaten nahe** sind (Startort ≤ 15 km, Pass ≤ 3 km). Beispiel: „Kesselberg“ → nur „Kesselberg (Pass)“, nicht Kesselberg (Titting) oder Herzogstand.
- `js/logic/regionText.js`: Fakten über Orte/Pässe **nur wörtlich aus Wikipedia-Auszügen** (mit Fußnote [n]); verbindende Sätze enthalten nur von der App berechnete Zahlen. Kein Artikel → kein Beschreibungstext (nichts erfinden, nicht „umschreiben“ lassen).
- Lizenz CC BY-SA 4.0: Quellenliste mit Links + Lizenzhinweis wird angezeigt. Ergebnisse 7 Tage im Zwischenspeicher.

### Radsport-Kategorie
- Formel: **Punkte = Länge in Metern × durchschnittliche Steigung in Prozent**.
- Grenzen stehen in **einer** Datei `js/settings.js` und können dort einfach geändert werden:

```
Kat. 4 ab  8.000
Kat. 3 ab 16.000
Kat. 2 ab 32.000
Kat. 1 ab 64.000
HC     ab 80.000
```
- Unter 8.000 Punkten: „ohne Kategorie“.
- Farben für Steigung pro Kilometer (ebenfalls in `js/settings.js`, Grenzen anpassbar): grün < 4 %, gelb 4–6 %, orange 6–8 %, rot 8–10 %, dunkel (Nachtblau `#2b2d42`) ≥ 10 % – ruhige, moderne Töne (`#6cb87a`, `#f0c955`, `#ee9748`, `#d9574a`, `#2b2d42`); Kategorie-Farben nutzen dieselbe Reihe (Kat. 4 grün … HC dunkel).
- Geschätzte Fahrzeit: einfache, einstellbare Formel (Grundgeschwindigkeit in der Ebene + Zeit pro Höhenmeter). Immer als „Schätzung“ beschriftet.

### Design: „Tappa“ – modernes Giro-Roadbook in Blau und warmem Weiß (Entscheidung des Nutzers, 11.12.2026)
- Verlauf: Zuerst Papier-Roadbook (Serifen, Pastell, Sepia-Karte) gewählt, gefiel aber nicht ganz. Zweite Runde mit drei blau-weißen Vorschauen (1 Tappa – Giro modern, 2 Étape – Tour modern, 3 Bleu – nur Blautöne) → **1 Tappa**. Vorschau-Dateien danach gelöscht.
- Vorbild: Giro-Etappenprofile (flache Fläche, dunkles km-Band mit weißen Zahlen, eckige Bergwertungs-Marken, dünne Linien zu Name/Höhe, serifenlose Schrift).
- Farben/Schrift zentral oben in `css/style.css` (`:root`): warmes Weiß `#fbf8f1` (Flächen `#f3efe6`), Schrift Dunkelblau `#1b2a41`, Navy `#172a45` (Kopfzeile, Linien), Akzent ruhiges Blau `#2a5590`, Warnwerte rot `#c2453a`. Schrift „Segoe UI“/Systemschrift (keine Web-Fonts). Überschriften in Großbuchstaben mit blauem Balken links, Kennzahlen linksbündig mit blauem Strich.
- **Karte bleibt in den normalen OpenStreetMap-Farben** (Wunsch des Nutzers: sonst schlecht erkennbar) – kein CSS-Filter, Standard-Stecknadel. Route in Blau (`MAP_STYLE` in `js/ui/map.js`, im PDF `ROUTE_COLOR` in `roadbook.js`).
- **Etappenprofil = Highlight** (`js/ui/elevationProfile.js`, Aussehen in `PROFILE_STYLE`): flach (3D-Kante abschaltbar über `extrude`), Anstiege kilometerweise in Steigungsfarben, über jedem Gipfel Name (Großbuchstaben), Passhöhe und eckiges Kategorie-Abzeichen (`badge`: square | circle | shield; überlappende eine Etage höher), dunkelblaues km-Band (`axisBand`), Start/Ziel mit Ort, Maus zeigt km + Höhe und den Punkt auf der Karte. Breite = echte Breite des Platzes, mindestens 680 px (auf dem Handy seitlich wischen). Wird auch im Roadbook-PDF benutzt.
- Anstiegskarten (`js/ui/climbCards.js`): Navy-Kante oben, Nummer im Navy-Quadrat, gleiches Abzeichen wie im Profil (`badgeParts`), Mini-Profil mit Steigung je km.
- Reiter-Symbole: Satz A „Feine Linie“ (Entscheidung des Nutzers, 14.12.2026; Auswahl aus 3 Vorschauen): dünne SVG-Striche in `index.html`, blauer Akzent beim aktiven Reiter (`.tab-icon`, `.acc` in `style.css`). Gleicher Stil im Knopf „Poster erstellen“ (Blatt mit Bergkurve und Sonne, `.btn-icon`, Akzent hellblau auf blauem Knopf) statt Pokal-Emoji. Keine Emojis (Windows zeigt z. B. Flaggen-Emojis nur als Buchstaben).
- Handy: Seite scrollt als Ganzes (vorher rutschte der Ergebnisbereich oben aus dem Bild – behoben).
- Die Cover-Stile des PDFs (Vintage, Skizze, Modern, Topo) bleiben bewusst eigenständig.

### Speichern (Datenschicht)
- **Entscheidung des Nutzers (11.12.2026): IndexedDB** (Datenbank im Browser, Name `rennrad-roadbook`, Tabellen `routes`, `folders`, seit 14.12.2026 `climbsDone` und `climbFolders` → DB-Version 3). localStorage wäre mit ~5 MB zu klein (eine Route ≈ 85–150 KB) und wird schon vom Zwischenspeicher genutzt.
- Der Rest der App greift **nie direkt** auf die Datenbank zu, sondern nur über `js/storage/storage.js`: `listRoutes`, `getRoute`, `saveRoute`, `renameRoute`, `duplicateRoute`, `deleteRoute` (entfernt die Route auch aus allen Ordnern), `listFolders`, `getFolder`, `saveFolder`, `deleteFolder` (Routen bleiben), `setRouteInFolder`, `listDoneClimbs`, `setClimbDone`, `listClimbFolders`, `saveClimbFolder`, `deleteClimbFolder`, `setClimbInFolder`, `exportAll`, `validateBackup`, `importAll`. Alle `async` → später Online-Datenbank möglich.
- Daten gehören zur Adresse `http://localhost:8080` in genau diesem Browser. Anderer Browser/anderer Port = andere (leere) Datenbank → dafür gibt es die Sicherung.
- Datenmodell:
  - **Route**: `id`, `name`, `createdAt`, `updatedAt`, `start` {lat, lon, name}, `wishDistanceKm`, `wishTime`, `plan` {`coordinates` [lon, lat, ele] von ORS (6 Nachkommastellen, Höhe 0,1 m), `distanceM`, `ascentM`, `climbs` (auf der Route gemessen), `distanceVerdict`, `detourNote`}, `stats` {distanceM, ascentM, climbCount}. Geglättetes Profil, Fahrzeit und Kategorie werden beim Öffnen neu berechnet (`js/logic/savedRoute.js`), Regionstext wird neu geladen (Zwischenspeicher).
  - **Ordner**: `id`, `name`, `createdAt`, `updatedAt`, `dateFrom`/`dateTo` (optional, „JJJJ-MM-TT“), `items: [{ routeId, day }]` → Route nur per `id` verknüpft; Reihenfolge von `items` = Sortierung; `day` optional (mit Zeitraum: „Tag 2 · Mi., 13.05.“).
  - **Geschafft**: `{ id, doneAt }` – `id` = Auffahrt aus `data/anstiege.json` (`<pass>@<lat>,<lon>` des Fußes).
  - **Sicherung** (JSON-Datei `roadbook-sicherung-JJJJ-MM-TT.json`): `{ format: "rennrad-roadbook-sicherung", version: 1, exportedAt, routes, folders, climbsDone, climbFolders }` (`climbsDone` und `climbFolders` optional, fehlen in alten Sicherungen). Einlesen ergänzt; gleiche `id` wird durch den Stand der Sicherung ersetzt (vorher Rückfrage).

### API-Schlüssel
- `js/config.example.js` (wird committet): Vorlage ohne echten Schlüssel.
- `js/config.js` (in `.gitignore`, wird **nie** hochgeladen): Kopie der Vorlage mit dem echten Schlüssel, trägt der Nutzer selbst ein.
- **Gemeinsamer Schlüssel online (Entscheidung des Nutzers, 16.12.2026):** Die App ist nur für Freunde und Familie; alle nutzen den ORS-Schlüssel des Nutzers, niemand muss einen eingeben. Der Schlüssel steht in `js/sharedKey.js` (`SHARED_ORS_KEY`, wird committet und veröffentlicht). Reihenfolge in `loadConfig.js`: `config.js` → `sharedKey.js` (`keySource: 'shared'`) → im Browser gespeicherter Schlüssel. Mit gemeinsamem Schlüssel gibt es weder Kasten noch Knopf. **Risiko bewusst akzeptiert:** Das Repository ist öffentlich, der Schlüssel ist damit für jeden lesbar und kann missbraucht werden (dann ist das Tageskontingent für alle weg). Austauschen: auf account.heigit.org neuen Schlüssel erzeugen (alten löschen), in `js/sharedKey.js` und `js/config.js` ersetzen, committen, veröffentlichen (siehe unten). Leeres `SHARED_ORS_KEY` = wieder „jeder bringt seinen eigenen Schlüssel“ (nächster Punkt).
- **Online (GitHub Pages, Entscheidung des Nutzers 14.12.2026, gilt nur noch bei leerem `SHARED_ORS_KEY`): jeder Nutzer bringt seinen eigenen kostenlosen Schlüssel mit.** Fehlt `js/config.js` (online immer), zeigt die App oben einen Kasten mit Anleitung (account.heigit.org → API Keys → einfügen). Der Schlüssel wird mit einer kleinen Ortssuche geprüft (`testKey`) und nur im Browser gespeichert (localStorage `col-ors-key`, `saveBrowserKey`/`clearBrowserKey` in `loadConfig.js`). Knopf „Schlüssel“ / „Schlüssel fehlt“ oben rechts öffnet den Kasten wieder (dort auch löschen); „Später“ blendet ihn für die Sitzung aus. `config.js` hat Vorrang – auf dem eigenen Rechner gibt es weder Kasten noch Knopf. Anstiege-Verzeichnis, Routen, Ordner, Poster und Roadbook gehen ohne Schlüssel. Daten jedes Freundes liegen in seinem Browser (IndexedDB je Adresse).
- **Veröffentlichen (GitHub Pages):** Repository `https://github.com/andi4411/col` (öffentlich), Seite `https://andi4411.github.io/col/`. Git-Remote `github`. Hochgeladen wird **nicht** `main`, sondern der Zweig `online`: je Veröffentlichung ein Commit mit dem aktuellen Inhalt (`git commit-tree "HEAD^{tree}" -p online`) und Absender `andi4411 <andi4411@users.noreply.github.com>` (Autor UND Committer per Umgebungsvariablen) – so steht die Firmen-E-Mail aus dem lokalen Verlauf nicht öffentlich. Dann `git branch -f online <commit>` und `git push github online:main` (Anmeldung über Git Credential Manager im Browser; beim ersten Mal im Terminal-Reiter starten, sonst ist das Fenster versteckt). Vorher prüfen: `js/config.js` nicht im Baum, `js/sharedKey.js` schon. Pages: Settings → Pages → Branch `main`, Ordner `/ (root)`.
- Hinweis: Bei einer reinen Browser-App ist der Schlüssel technisch im Browser sichtbar. Für die lokale Nutzung ist das in Ordnung; bevor die App öffentlich online geht, braucht es einen kleinen Server, der den Schlüssel versteckt. (Für Freunde & Familie seit 16.12.2026 bewusst ohne Server, siehe „Gemeinsamer Schlüssel“.)

### Geplante Ordnerstruktur
```
Rennrad-Roadbook/
├─ index.html            Startseite (Planer)
├─ roadbook.html         Roadbook zum Drucken / als PDF (css/roadbook.css)
├─ poster.html           Pässe-Poster zum Drucken / als PDF (css/poster.css)
├─ anstiege-bauen.html   Bauseite für data/anstiege.json (nur für Entwickler)
├─ auffahrten-bauen.html Bauseite für data/auffahrten.json (nur für Entwickler, über mehrere Tage)
├─ css/style.css
├─ js/
│  ├─ config.example.js  Vorlage für API-Schlüssel & Adressen
│  ├─ config.js          echter Schlüssel (NICHT in Git)
│  ├─ sharedKey.js       gemeinsamer Schlüssel für die Online-Version (veröffentlicht)
│  ├─ loadConfig.js      lädt config.js (sonst Vorlage + Hinweis)
│  ├─ settings.js        Kategorie-Grenzen, Steigungsfarben, Fahrzeit-Formel
│  ├─ app.js             Steuerung der Seiten
│  ├─ api/               geocode.js, ors.js, overpass.js, quaeldich.js, wikipedia.js
│  ├─ logic/             climbs.js, climbSides.js, categories.js, profile.js, roundtrip.js, overlap.js, ridingTime.js, regionText.js, gpx.js, savedRoute.js, folderZip.js, surface.js, folderDays.js, alpineBuild.js, climbDirectory.js
│  ├─ anstiege/          builder.js (Bauseite Verzeichnis), auffahrtenBuilder.js (Bauseite Auffahrten)
│  ├─ roadbook/          roadbook.js (Druckseite), coverArt.js (Cover + Ordnerbilder), poster.js
│  ├─ storage/           cache.js (Zwischenspeicher), storage.js (Routen & Ordner, IndexedDB)
│  └─ ui/                map.js, climbList.js, routeResult.js, elevationProfile.js, climbCards.js, regionTextView.js, library.js, climbDirectory.js, contourArt.js
├─ data/quaeldich-paesse.geojson  Pässe von quaeldich.de (ODbL)
├─ data/anstiege-liste.json       Pässe + Talorte fürs Verzeichnis
├─ data/anstiege.json             fertiges Verzeichnis (gebaut, nicht von Hand ändern)
├─ data/auffahrten-startpunkte.json feste Startpunkte für „Andere Auffahrten“ (von Hand)
├─ data/startorte-wikipedia.json   Talorte je Pass aus Wikipedia-Infoboxen (gebaut 15.12.2026)
├─ data/auffahrten.json            vorab gemessene Auffahrten ab festen Startorten (gebaut, nicht von Hand ändern)
├─ start.cmd / start.ps1 Mini-Server zum Starten
├─ .claude/launch.json   Vorschau-Konfiguration
├─ .gitignore
└─ CLAUDE.md
```

---

## Bauplan in kleinen Schritten

Jeder Schritt endet mit: im Browser testen → funktioniert → Git-Commit.

- [x] **Schritt 0 – Grundlagen:** CLAUDE.md, Git, `.gitignore`.
- [x] **Schritt 1 – Grundgerüst:** Mini-Server (`start.cmd`/`start.ps1`); große Leaflet-Karte; Eingabebereich (Startort per Suche oder Kartenklick, Distanz Pflicht, Zeit optional, mit Prüfung); `config.example.js`/`config.js` (ignoriert); Ortssuche über Pelias (`js/api/geocode.js`).
- [x] **Schritt 2–3 – Ortssuche mit echtem Schlüssel** getestet (funktioniert).
- [x] **Schritt 4 – Anstiege finden:** Umkreis = Distanz × 0,35 (10–80 km); Pässe per Overpass; Anstieg aus echter ORS-Route mit Höhen (siehe oben); Kategorie aus `settings.js`. Liste mit Häkchen, farbigem Kategorie-Abzeichen, Filter „ab Kat. X“; nummerierte Punkte + Anstiegslinie auf der Karte; Button „Route planen“ (zeigt bisher nur die Auswahl).
- [x] **Schritt 4b – quäldich als zweite Pass-Quelle:** lokale ODbL-Datei, Zusammenführen mit OSM, Quelle + Link je Anstieg. Test Bad Tölz/100 km (nur quäldich, Overpass war überlastet): 13 Anstiege, u. a. Wallberg Kat. 1 (8,6 km/724 Hm/Ø 8,4 %).
- [x] **Schritt 5 – Rundtour planen** (`js/logic/roundtrip.js`, `ridingTime.js`, `ui/routeResult.js`, `ui/elevationProfile.js`):
  - Reihenfolge: Anstiege nach Himmelsrichtung vom Start sortiert; beide Umlaufrichtungen berechnet, die nähere an der Wunschdistanz gewinnt.
  - Wegpunkte je Anstieg: Fuß (`climb.line[0]`) + Passhöhe → Anstieg wird von der gelisteten Seite gefahren.
  - Zu kurz (> 10 % unter Wunsch): Umweg-Wegpunkt seitlich der längsten Verbindungsstrecke (Dreiecks-Formel, Straßenfaktor aus der Route), `radiuses: -1` für diesen Punkt; bis 3 Versuche, Größe wird jeweils nachgeregelt. Zu lang: ehrlicher Hinweis, nichts weggelassen.
  - Anstiege werden auf der fertigen Route neu gesucht und gemessen (gleicher Algorithmus wie in climbs.js).
  - Höhenmeter = Summe der Anstiege im geglätteten Profil. Fahrzeit: 25 km/h Ebene, 800 Hm/h bergauf (ab 2 %), 35 km/h bergab (ab −3 %), ohne Pausen; Warnung bei > 10 % Abweichung (alles in `settings.js`).
  - Anzeige unter der Karte: Kennzahlen, Hinweise, Anstiege in Fahrtreihenfolge, SVG-Höhenprofil (Anstiege in Kategorie-Farbe + Beschriftung, Maus zeigt Punkt auf der Karte).
  - Getestet (Bad Tölz): Kesselberg + Achenpass, Wunsch 100 km/4 h → 110,8 km, 1.574 Hm, 4:55 h (beide Warnungen korrekt). Nur Kesselberg: Wunsch 80 km → 79,4 km; 120 km → 126,3 km (Umweg, nur ~1 km doppelt gefahren).
  - Alle ORS-Anfragen laufen über eine gemeinsame Drossel in `js/api/ors.js` (1,6 s Abstand).
- [x] **Schritt 5b – Nur quäldich als Pass-Quelle** (OSM per Schalter), 404-„keine Route“ wird zwischengespeichert.
- [x] **Schritt 5c – Rundwege, „Andere Route“, Runde ohne Anstiege** (Wünsche des Nutzers, 11.12.2026; Einstellungen in `ROUTE_PLANNING`):
  - **Keine Hin-und-zurück-Stücke** (`js/logic/overlap.js`): Stellen, die später in Gegenrichtung (≤ 30 m, ≥ 300 m Abstand auf der Strecke) erneut befahren werden, zählen als „doppelt“. Ausgenommen: Stücke bis an eine Passhöhe (Sackgassen-Anstieg) und die Ortsausfahrt (1,5 km um den Start); < 300 m ignoriert. Hinweis ab 500 m.
  - Auswahl unter allen berechneten Kandidaten: Kosten = |Distanz − Wunsch| + 3 × doppelte Meter + Wunschdistanz je verlorenem Anstieg (ein gewählter Anstieg muss auf der Route erkennbar sein).
  - Ablauf mit Anstiegen (`roundtrip.js`): beide Richtungen → Umweg-Kandidaten (3 längste Verbindungsstrecken × 2 Seiten × 3 Positionen, bis 4 Versuche) → Reparatur (bis 4 Versuche): a) Umweg-Punkt auf Sackgasse → an die Abzweigung verlegen; b) Route bis zum doppelten Stück behalten, Rest neu mit `avoid_polygons` (Rechtecke 200 × 160 m entlang des schon gefahrenen Stücks, Start/Wegpunkte frei) – getestet: Rückweg Gmund → Bad Tölz nur noch 5 % gleich; c) seitliche Wegpunkte (Hin- und Rückweg auseinander). Dauer ca. 10–16 s.
  - **„Andere Route“**: Erneuter Klick mit gleicher Eingabe (Start, Distanz, Radtyp, Auswahl) = nächste Variante (`variant`), frühere Routen (max. 6) zählen nicht. Neu = höchstens 75 % auf einer früheren Route. Eine neue Variante wird nur genommen, wenn sie höchstens 15 % (der Wunschdistanz) schlechter ist als die beste – sonst Hinweis „keine deutlich andere Route“.
  - **Runde ohne Anstiege**: Button ist immer aktiv („Route ohne Anstiege planen“); ORS-Option `round_trip` {length, points 3–5, seed}. ORS trifft die Länge nur ungefähr (Test 80 km → 86–114 km) → einmal nachregeln, sonst nächster seed (bis 6 Anfragen).
  - Getestet 11.12.2026: Bad Tölz/100 km Kesselberg: 3 Varianten 102,6/96,3/99,6 km, 0 km doppelt (vorher 2–6 km Stichstraße zum Umweg-Punkt). Wallberg + Spitzingsattel: 17,3 → 1,6 km doppelt, 2. Variante 0 km. Schongau Hoher Peißenberg + Auerberg: 100,9/96,6 km ohne Doppelung. Flach Bad Tölz 100,5/93,7/107,3 km, Schongau 103,6/105,0 km.
- [x] **Schritt 6/7 – Karte, Kennzahlen, Höhenprofil:** bereits in Schritt 5 enthalten (Ergebnisbereich unter der Karte).
- [x] **Schritt 8 – Roadbook-Karten + Regionstext** (`js/ui/climbCards.js`, `js/ui/regionTextView.js`): je Anstieg eine Karte (Kopf in Kategorie-Farbe, Beginn bei km, Länge, Hm, Ø, max., Passhöhe, quäldich-Link) mit Mini-Profil: jeder km in `GRADIENT_COLORS` eingefärbt (grün < 4, gelb 4–6, orange 6–8, rot 8–10, schwarz ≥ 10 %) + Steigungszahl; Legende. Darunter „Das Roadbook“ aus Wikipedia (siehe oben). Getestet Bad Tölz/120 km mit Kesselberg, Achenpass, Spitzingsattel: alle 4 Artikel korrekt gefunden.
- [x] **Roadbook-PDF + Ordner-Vorschaubilder** (Wunsch des Nutzers, 11.12.2026):
  - Eigene Seite `roadbook.html?route=<id>` bzw. `?folder=<id>` (`js/roadbook/roadbook.js`, `css/roadbook.css`), geöffnet über „Roadbook-PDF“ in „Meine Routen“ und in der Ordner-Ansicht (neuer Tab).
  - **Entscheidung des Nutzers: PDF über den Druckdialog** des Browsers („Als PDF speichern“), keine PDF-Bibliothek. A4 mit `@page`, Cover randlos (benannte Seite `cover`), `print-color-adjust: exact`. Druckknopf wird erst frei, wenn Karten-Kacheln, Regionstexte und Schriften geladen sind (Karten max. 12 s).
  - Inhalt: Cover → (nur Ordner) Etappenübersicht mit Tabelle + Karte aller Etappen → je Etappe Kopf, Kennzahlen, Karte, Höhenprofil, Anstiegskarten, Regionstext (Fußnoten-IDs je Etappe eindeutig) → Quellen & Hinweise. Anstiege je Etappe in Fahrtreihenfolge 1, 2, 3 … nummeriert.
  - **Cover (Entscheidung: Auswahl + „Überrasch mich“)**, `js/roadbook/coverArt.js`: Vintage-Plakat, Skizze, Modern, Topo-Karte; „Neu würfeln“ wechselt Farben/Stil. Die Berg-Silhouette ist **immer das echte Höhenprofil** der Route(n) (`silhouetteFrom`), Höhenangaben echt; Deko (Sonne, Wellen bei Küste < 40 m, Schnee ab 1.400 m, Radfahrer) ohne Zahlen.
  - Ordner-Vorschaubild (`thumbSvg`): echtes Profil + Motiv nach Ordnernamen (`themeFromName`: Trainingslager/Training → Stoppuhr; Mallorca/Meer/Küste → Meer; Alpen/Dolomiten → Schnee; sonst klassisch), in der Ordnerliste klein, in der Ordner-Ansicht groß.
  - Datumshilfen für Ordner in `js/logic/folderDays.js` (von library.js und roadbook.js gemeinsam genutzt).
  - Getestet mit Ordner „Trainingslager“ (2 Etappen, 188,6 km) und Einzelroute: alle 4 Stile, keine Konsolenfehler, Inhalte vollständig.
- [x] **Schritt 9 – GPX-Download** (`js/logic/gpx.js`): Feld „Name der Route“ (vorbelegt: Startort – Anstiege) + Button „GPX herunterladen“ im Ergebnisbereich. GPX 1.1 (Namensraum topografix), `<metadata>` mit Name/Beschreibung, ein `<trk>`/`<trkseg>` mit allen ungeglätteten ORS-Punkten inkl. `<ele>`, Passhöhen als `<wpt>` (Symbol „Summit“, Nummer in Fahrtreihenfolge). Dateiname ohne Umlaute/Sonderzeichen. Getestet Bad Tölz/120 km: 3.996 Punkte, alle mit Höhe, gültiges XML.
- [x] **Schritt 10–12 – Speichern, Ordner, Sicherung** (Entscheidung des Nutzers: Reiter links „Planen | Meine Routen | Ordner“, Karte rechts bleibt):
  - `js/storage/storage.js` (IndexedDB), `js/logic/savedRoute.js` (Route ↔ Datensatz), `js/logic/folderZip.js` (ZIP mit JSZip), `js/ui/library.js` (beide Reiter), Karte: `showRouteCollection`/`clearRouteCollection`/`hideRouteLayer` in `map.js`, Farben `FOLDER_ROUTE_COLORS` in `settings.js`.
  - Ergebnisbereich: Name + „Speichern“ (neu speichern bzw. bei geöffneter Route umbenennen) + „GPX herunterladen“.
  - „Meine Routen“: öffnen (zeigt das komplette Roadbook wieder), GPX, umbenennen, duplizieren, löschen (Rückfrage), „In Ordner legen …“ (Häkchen je Ordner), Ordner-Abzeichen. Unten: „Alle Daten sichern“ / „Sicherung einlesen“.
  - „Ordner“: anlegen, Name und Zeitraum direkt änderbar, löschen (Routen bleiben). Übersicht oben (km, Hm, Anstiege + verschiedene, Tage), alle Routen farbig auf der Karte (Klick öffnet Route), Tag je Route, ▲/▼, „Nach Tagen sortieren“, Route hinzufügen/entfernen, „Alle GPX herunterladen“ (ZIP, Dateinamen `Tag-01_…gpx` bzw. `01_…gpx`).
  - Getestet (11.12.2026, Bad Tölz): 2 Routen gespeichert, Duplizieren/Umbenennen/Löschen, Ordner mit Zeitraum 12.–15.05.2026, Summe 230,1 km = 121,9 + 108,2, ZIP mit 2 gültigen GPX, Route in 2 Ordnern, Löschen entfernt sie aus beiden, Sicherung → Löschen → Einlesen stellt alles wieder her, falsche Datei wird abgelehnt, Daten überstehen Neuladen, Handy-Breite ohne Überlauf.
- [x] **Schritt 14 – Reiter „Anstiege“ (Anstiege-Verzeichnis mit Gamification)** (Wunsch des Nutzers, 14.12.2026):
  - **Datenbasis fest, nicht pro Nutzer gerechnet:** `data/anstiege.json`, gebaut mit `anstiege-bauen.html` (`js/anstiege/builder.js`, `js/logic/alpineBuild.js`, Parameter `ALPINE_BUILD` in `settings.js`). Pass-Liste + Talorte je Auffahrt in `data/anstiege-liste.json` (121 bekannte Alpenpässe in DE/AT/CH/IT/FR/SI, TextIDs aus der quäldich-Datei). Die Talorte legen nur fest, **wo** gemessen wird; Länge/Hm/Steigung kommen aus der echten ORS-Route vom Ort zur Passhöhe (ganzer Weg = Auffahrt).
  - „Alle Anstiege der Alpen“ ist nicht machbar (3.435 quäldich-Pässe in der Alpen-Box, je Pass mehrere Anfragen, Tageslimit 2.000) → kuratierte, erweiterbare Liste. Neue Pässe: TextID + Orte in `anstiege-liste.json` ergänzen, Bauseite laufen lassen (fertige Pässe bleiben), Datei herunterladen, nach `data/` legen.
  - Prüfungen beim Bauen (sonst wird die Auffahrt verworfen, Grund im Protokoll): Ortstreffer > 45 km vom Pass (gleichnamiger Ort), Höhe oben weicht > 150 m von quäldich ab, < 100 Hm, Route > 50 km oder > 7 × Luftlinie (Umweg; z. B. Mont Cenis ab Susa fuhr 340 km = 19 ×; Kehren-Auffahrten wie Superbagnères haben bis ca. 6 ×), Ø < 3 %.
  - Region: Ortssuche am Fuß; Italien → Südtirol/Trentino (Provinz), Frankreich → Département, Schweizer Kantone auf Deutsch (`regionLabel` in `js/logic/climbDirectory.js`).
  - **Häkchen „geschafft“** je Auffahrt (nicht je Pass: Stelvio ab Prad und ab Bormio getrennt), gespeichert in IndexedDB-Tabelle `climbsDone` (seit DB-Version 2) und in der Sicherung (`climbsDone`, optional).
  - Reiter (`js/ui/climbDirectory.js`): Trophäenschrank (x/y geschafft, Ring, Σ Hm, Σ km, höchster Punkt), Abzeichen (`CLIMB_BADGES` in `settings.js`: Stufen Bronze/Silber/Gold/Platin/Diamant, z. B. HC 1/5/10, Kat. 1–4, Höhenmeter 5.000/8.849 (Everest)/…, Passhöhe ≥ 2.500 m, Ø ≥ 9 %, Pass von 2 Seiten, Länder, Region komplett), Einblendung bei neuer Stufe. Suche, Status Alle/Geschafft/Offen, Land, Region, Kategorie, Gruppieren (Land/Region/Kategorie), Sortieren (Name, Hm, Länge, Ø, max., Passhöhe, Punkte, zuletzt geschafft) auf/ab. Filter bleibt gespeichert (localStorage). Karte zeigt die gefilterten Auffahrten (grün = geschafft).
  - Bergbilder (`js/ui/contourArt.js`): echtes Profil + „Höhenlinien“ (verkleinerte Kopien des Profils, reine Gestaltung), Höhe relativ zu den Höhenmetern.
  - **Poster** (`poster.html`, `js/roadbook/poster.js`, `css/poster.css`): öffnet sich mit genau der Auswahl/Sortierung des Reiters; PDF über den Druckdialog. Stile Nacht/Papier/Alpenglühen, Format A4/A3/A2, Haken und Abzeichen ein/aus, Titel/Untertitel direkt änderbar. Oben Kammlinien-Bild aus allen Profilen, Kennzahlen, Abzeichen, Kacheln (Spaltenzahl nach Menge).
- [x] **Schritt 14b – Europa-Klassiker + Anstiege-Ordner** (Wunsch des Nutzers, 14.12.2026):
  - **Nur die großen Klassiker** (Entscheidung des Nutzers, „sonst wird es zu viel“): Pyrenäen + Andorra, Ventoux, Vogesen/Jura, Spanien (Angliru, Covadonga, Navacerrada, Calar Alto, Rates), **Mallorca: 23 Auffahrten** (Wunsch des Nutzers „viel mehr“: Sa Calobra/Coll dels Reis, Puig Major, Sóller ×2, Randa ×2, Sant Salvador, Sa Bataia/Lluc, Femenia, Coll d’Honor/Orient, Castell d’Alaró, Valldemossa, Coll d’en Claret, Port des Canonge, Galilea ×2, Sa Gramola, Es Grau, Santueri, Puig de Maria, Talaia d’Albercutx/Formentor, Bonany, Son Font; verworfen u. a. Monti-Sion, Santa Llúcia, Puig d’Inca – Ø < 3 % oder < 100 Hm vom Talort), Kanaren (Teide, Pico de las Nieves), Portugal (Torre), Apennin/Sizilien (Blockhaus, Campo Imperatore, Ätna, Amiata …), Lombardei-Klassiker (Ghisallo, Sormano), Schwarzwald/Harz/Erzgebirge, Ardennen (Mur de Huy, Redoute), Bealach na Bà, Dalsnibba, Transfăgărășan/Transalpina. Nur Pässe, die in der quäldich-Datei stehen (Mallorca hat dort nur wenige Einträge).
  - Ortssuche liefert manchmal Bezirks-/Gemeindemittelpunkte statt des Dorfs (Argelès-Gazost → Arrondissement neben Hautacam, Saint-Lary-Soulan → Gemeindemitte am Berg) → Nachbardorf eintragen (Ayzac-Ost, Arras-en-Lavedan, Vignec). In Andorra lieferte die Rück-Ortssuche teils keinen Ort → Talort/Land aus den Fuß-Koordinaten von Hand eingetragen (La Cortinada, Canillo, Encamp).
  - Neue Länder in `COUNTRIES` (AND, ESP, PRT, BEL, GBR, NOR, ROU) und SVG-Flaggen in `contourArt.js`. Überschrift „Anstiege Europas“, Poster-Standard „COL · Pässe Europas“.
  - **Anstiege-Ordner (Entscheidung des Nutzers: eigene Ordner, getrennt von den Routen-Ordnern)**, z. B. „Trainingslager Mallorca 2026“: IndexedDB-Tabelle `climbFolders` (DB-Version 3) `{ id, name, createdAt, updatedAt, dateFrom?, dateTo?, climbIds:[…] }` – Anstiege nur per id verknüpft, einer kann in mehreren Ordnern liegen; in der Sicherung als `climbFolders` (optional). Funktionen in `storage.js`: `listClimbFolders`, `saveClimbFolder`, `deleteClimbFolder` (Häkchen bleiben), `setClimbInFolder`.
  - Reiter: Ordner-Bereich über den Filtern, einklappbar wie die Abzeichen (Zustand in localStorage `col-anstiege-ordner-offen`, Kopfzeile zeigt Anzahl und gewählten Ordner) („Alle Anstiege“ + Ordner mit Zeitraum und x/y geschafft), Name/Zeitraum direkt änderbar, Ordner löschen. Je Anstieg Ordner-Symbol → Häkchen je Ordner + „Neuer Ordner …“; Ordner-Schilder unter dem Anstieg. Gewählter Ordner wirkt wie ein Filter (`filter.folder`) und geht so auch ans **Poster** (Titel = Ordnername, oben der Zeitraum).
  - **Poster-Abzeichen bei Filter/Ordner** (Wunsch des Nutzers): nur aus den Auffahrten auf dem Poster berechnet (Überschrift „Abzeichen mit diesen Pässen“); ohne geschaffte Auffahrt in der Auswahl fällt der Abschnitt weg. Ungefiltert wie bisher alle Abzeichen.
  - **Poster „Auf eine Seite einpassen“** (Wunsch des Nutzers, Standard an): Blatt = genau eine Seite (Druck: Seitenhöhe − 0,6 mm gegen leere 2. Seite durch Rundung). Passt der Inhalt nicht, der Reihe nach: Kammlinien-Bild flacher (60 %, 35 %) und mehr Spalten (Kacheln mind. 20 mm breit), dann alles per CSS `zoom` verkleinern, Breite dabei 1/zoom (volle Breite bleibt), größter passender Faktor per Intervallhalbierung (`fitToPage` in `poster.js`). Gemessen A4: Mallorca 23 ohne Verkleinern, Spanien 39 Zoom 0,80, alle 298 Zoom 0,44 (sehr klein).
  - **Start und Ziel auf der Karte** (Wunsch des Nutzers): ab Zoom 11 kleine Marken für alle Auffahrten im Ausschnitt (Start = Kreis mit ▶ am Fuß, Ziel = Schachbrettflagge an der Passhöhe); Klick auf Anstieg (Liste oder Karte) → große Marken mit Beschriftung „START · Ort Höhe“ / „ZIEL · Pass Höhe“ (Beschriftung erst ab Zoom 8). Code `renderEndpoints`/`renderFocus` in `js/ui/climbDirectory.js`. Stand Daten: 298 Auffahrten, 214 Pässe.
- [x] **Schritt 15 – Andere Auffahrten beim Planen** (Wunsch des Nutzers, 14.12.2026; `js/logic/climbSides.js`, Einstellungen `CLIMB_SIDES` in `settings.js`):
  - Jeder Anstieg steht nur **einmal** in der Liste. Knopf „Andere Auffahrten zeigen“ → App holt Radrouten aus 6 Himmelsrichtungen (10 km Luftlinie, Punkt rastet auf die nächste Straße ein; beginnt der Anstieg am Routenanfang, noch einmal aus 20 km) zur Passhöhe und misst die Auffahrten (`analyseApproach`). **Weitersuchen mit Sperrstellen** (Wunsch des Nutzers nach Test Hoher Peißenberg): danach bis zu 2 Zusatzrunden, in denen jede bekannte Auffahrt (inkl. „deiner Anfahrt“) unten an einer Stelle gesperrt wird (`avoid_polygons`, Quadrat 240 m, bei 35 % der Linie bzw. einer Stelle, die nicht auf einer anderen Auffahrt liegt) und dieselben Richtungen erneut gefragt werden. Grund: Der Routenplaner nimmt von weit weg immer die größere Straße; die asphaltierte Waldstraße Peißenberg → Hoher Peißenberg kam so nie heraus (mit Sperre im Ort Hohenpeißenberg sofort). Dauer beim ersten Mal ca. 20–30 s, dann Zwischenspeicher (`sides:v10:…`, ohne Startort).
  - Gemessen wird hier die **ganze Auffahrt vom Tal**: Gegenabfahrten bis 50 m erlaubt (`dipToleranceM`) oder bis 15 % der Höhenmeter vom Talboden bis zum Gipfel, max. 250 m (`dipShare`, `maxDipM`, `lowestWithDips` in climbs.js; Kühtai ab Haiming: auf 1.703 m, 161 m hinab nach Ochsengarten, dann zum Pass), kein Stopp am flachen Kilometer (`climbSegmentEndingAt(…, { ignoreDips: true })`), flache Anfahrt am Fuß wird abgeschnitten. Grund: Auerberg von Westen fährt man auf 939 m, dann 36 m hinab zur Kreuzung und zum Gipfel – mit den normalen Regeln blieb nur das gemeinsame Endstück (1,5 km) übrig.
  - Gleiche Auffahrt = der Fuß der einen liegt (≤ 100 m) auf der Linie der anderen, ODER eine von beiden hat kein eigenes Steigungsstück (auf eigener Straße, > 60 m von der anderen, mind. 50 Hm und 40 % ihrer Hm; `minOwnGainM`, `minOwnGainShare`). Dass sich Auffahrten oben treffen, macht sie nicht gleich. Verworfen: Anteil-Vergleich ganzer Linien bzw. der oberen 70 % (am Auerberg teilen sich alle die Gipfelstraße → alles „gleich“). Bei zwei gleichen bleibt beim Rennrad die asphaltierte, sonst die vollständigere (mehr Hm; Kühtai: Oetz-Auffahrt statt Teilstück ab Ochsengarten) (Waldstraße: eine Variante hatte unten 389 m Schotter). **Start liegt schon am Berg** (Anstieg aus der Suche beginnt am Routenanfang): Das Reststück („deine Anfahrt“) wird durch die vollständige Auffahrt derselben Straße ersetzt, keine Auffahrt ist vorgewählt, Hinweis in der Auswahl. Auffahrten mit Ø < 3 % fallen weg (lange Anfahrt übers Hochland, z. B. 15,5 km ab Wessobrunn). Auffahrt 1 ist immer „deine Anfahrt“ aus der Suche. Rennrad: Auffahrten mit Schotter fallen weg.
  - **„Deine Anfahrt“ ist oft nur ein Teilstück** (Fehler vom Nutzer gemeldet, 14.12.2026): Wer westlich startet (Marktoberdorf, Stötten), kommt am Auerberg über eine Kuppe (939 m) und 36 m hinab zur Kreuzung → die Suche zählt nur 1,5 km/139 Hm (Kat. 4) ab der Kreuzung. Diese Kreuzung liegt auf ALLEN Auffahrten → die Doppel-Erkennung warf alle weg („keine andere Auffahrt“). Jetzt merkt sich die Suche `approachPoint` (Punkt der Anfahrt 500 m unter dem Fuß, Zwischenspeicher `climb:v9`), und gegen „deine Anfahrt“ gilt `sameAsPiece`: führt eine Auffahrt über diesen Punkt, ist es deine Straße (erscheint nur, wenn sie ≥ 1,5 × so viele Hm hat, `fullerGainFactor` – die ganze Auffahrt ab Stötten 7,3 km/316 Hm); sonst eigene Auffahrt, außer sie beginnt auf deinem Stück oder hat kein eigenes Steigungsstück. Getestet: ab Marktoberdorf 6 Auffahrten, ab Burggen/Lechbruck wie vorher 5, Hoher Peißenberg zusätzlich die 10,8-km-Auffahrt von Osten, Kühtai unverändert.
  - **Fuß feiner setzen + „deine Anfahrt“ als ganze Auffahrt** (Wunsch des Nutzers nach Test Auerberg, 14.12.2026, mit eingezeichneten Startpunkten): Ganze Auffahrten begannen „im Nirgendwo“ draußen im Tal. `refineWholeAscentFoot` (climbs.js, nur bei `ignoreDips`): a) Senke nach einem kleinen Buckel am Fuß (≤ 40 m bzw. 15 % der Hm, `footDip…`) → Fuß in die letzte Senke (Oberkehlen: 735 → 769 → 749 m); b) solange die nächsten 500 m < 4 % haben, Fuß nach oben (`footCheckLengthM`, `footMinGradientPercent`; Bernbeuren: erst 1,8 km mit ca. 2 %). Ist „deine Anfahrt“ nur ein Teilstück, misst die App die ganze Auffahrt **über deine Straße**: Route ab `approachFarPoint` (10 km unter dem Fuß auf deiner Route) über `approachPoint` und deinen Fuß zum Gipfel (`wholeAscentFromYourRoute`, Zwischenspeicher `sideown:v2:…`); hat sie ≥ 1,5 × Hm, ersetzt sie „deine Anfahrt“ (auch in der Liste, `extendsSearch`, `wholeAscent`). Nicht frei routen: ab Schongau nahm der Routenplaner sonst die Straße ab Peißenberg. Gemessen ab Marktoberdorf: vorher 1,5 km/139 Hm Kat. 4, jetzt ab Stötten 6,9 km/310 Hm Kat. 3, Runde 61,3 km; Oberkehlen-Fuß genau am vom Nutzer markierten Punkt (749 m), Stötten ca. 350 m davor, Bernbeuren im Ort. Grenze: Die Suche aus festen Himmelsrichtungen findet nicht jedes Mal jede Straße (die Südstraße ab Bernbeuren fehlte im letzten Lauf).
  - **Feste Startpunkte** (Wunsch des Nutzers, 14.12.2026: „wo der klassische Anstieg startet“). quäldich-Datei hat nur den Passpunkt, Auffahrten/Startorte stehen nur auf der Webseite (nicht auslesen!). Kein offenes Verzeichnis gefunden (Strava-Segmentsuche wird für normale Entwickler abgeschaltet und darf Daten nur dem jeweiligen Nutzer zeigen; Climbfinder & Co. ohne Schnittstelle; OSM hat keine Anstiegs-Einträge). Deshalb misst `knownStartSides` (climbSides.js) vor der Himmelsrichtungs-Suche ab festen Startpunkten, Quellen der Reihe nach: 1. **eigene Liste** `data/auffahrten-startpunkte.json` (TextID → `{ name, lat, lon, ueber: [[lat, lon]] }`, Anstieg beginnt genau dort: `fromStart` in `climbSegmentEndingAt`; auf der Runde ebenso: `fixedFoot`/`withFixedFoot` in roundtrip.js); Auerberg: Bernbeuren, Stötten, Oberkehlen (vom Nutzer auf der Karte markiert); 2. Talorte aus `data/anstiege-liste.json` (Verzeichnis); 3. sonst **Wikipedia-Infobox Pass**, Felder ORT1/ORT2 (`passValleyTowns` in wikipedia.js, z. B. Stilfser Joch → Prad, Bormio; Achenpass → Kreuth, Achenkirch; Berge wie Auerberg haben keine). Talort per Ortssuche (≤ 45 km, `maxTownDistanceKm`), dann ganze Auffahrt mit verfeinertem Fuß. Feste Auffahrten werden nie durch gesuchte Varianten ersetzt; liegt eine auf deiner Straße (über `approachPoint`, sonst Fuß auf/unter deinem Stück, ≥ 80 % der Hm `knownMinGainShare`), wird sie „deine Anfahrt“. Anzeige: „Startpunkt aus deiner Liste“ / „Talort aus der Anstiege-Liste“ / „Talort laut Wikipedia“. Getestet: Auerberg ab Burggen → deine Anfahrt ab Bernbeuren 3,4 km/255 Hm, ab Marktoberdorf → ab Stötten 6,4 km/284 Hm, beide Kat. 3, jeweils + Stötten/Oberkehlen/Bernbeuren; Kesselberg ab Kochel (Verzeichnis-Liste); Kühtai Oetz + Kematen; Achenpass Kreuth + Achenkirch (Wikipedia). Zwischenspeicher `sides:v10`, `wikitowns:v1`.
  - Anzeige: Auswahl unter dem Anstieg (Auffahrt 1 gelb, 2 blau, 3 grün, 4 schwarz, 5 rot, 6 lila; Richtung, Ort am Fuß, Länge, Hm, Ø, max., Kategorie). Karte zeigt solange **nur diesen Anstieg** mit allen Auffahrten in ihren Farben und nummerierten Startpunkten; Klick auf Linie/Punkt wählt. Zuklappen = wieder alle Anstiege.
  - Wahl ersetzt den Anstieg in der Liste (Werte, Kategorie, Fuß), hakt ihn an; die Routenplanung fährt über den Fuß der gewählten Seite. Auf der fertigen Runde wird so eine Auffahrt auch als ganze Auffahrt gemessen (`wholeAscent`, bleibt in gespeicherten Routen erhalten).
  - Getestet Schongau/60 km: Auerberg 5 Auffahrten – Osten (deine Anfahrt) 3,2 km/253 Hm, Norden ab Rettenbach 5,8 km/239 Hm, Westen ab Stötten 7,3 km/316 Hm, Südhang 9,1 km/309 Hm, ab Steinbach 7,6 km/301 Hm (letzte zwei erst durch Sperrstellen). Hoher Peißenberg: deine Anfahrt ab Hohenpeißenberg 2,7 km/200 Hm + Waldstraße ab Peißenberg 7,5 km/386 Hm (Kat. 2); die frühere Doppelung (zwei Parallelstraßen in Peißenberg) ist weg. Kühtaisattel (Start in Kühtai, vorher nur 2,2 km/Kat. 4): ab Haiming 20,1 km/1.349 Hm, ab Unterperfuss 24,1 km/1.421 Hm, ab Oetz 17,7 km/1.239 Hm – alle HC. Zwischenspeicher `sides:v10:…`. Runde über Stötten: 61,9 km, Auerberg bei km 37,6 mit 7,4 km/314 Hm (Kat. 3).
- [x] **Schritt 15b – Startorte nur noch aus Dateien** (Entscheidung des Nutzers, 15.12.2026: „lieber die ein oder andere Auffahrt weglassen, dafür sind die, die da sind, richtig“):
  - Neue Datei `data/startorte-wikipedia.json`: einmal gebaut aus allen Artikeln der deutschen Wikipedia mit `{{Infobox Pass}}` (1.788 Artikel, 1.293 mit ORT-Feldern) – Felder ORT/SEITE/LÄNGE/HD. Zuordnung zum quäldich-Pass: Artikel ≤ 3 km vom Passpunkt, Höhe ±150 m, Name enthält den anderen oder ≤ 1 km. Ergebnis 654 Pässe, 1.307 Startorte. `pruefen: true` (115 Pässe: Name weicht ab oder > 1 km, z. B. Kalmit → Hahnenschritt falsch, Passo Pordoi → Pordoijoch richtig) wird standardmäßig NICHT benutzt (`useUncheckedWikipedia`); nach Kontrolle das Feld entfernen. `keinOrt: true` (Pass/Alm/Hütte statt Talort) wird übersprungen. Wikipedia-API aus der Cloud-Sitzung: „too many requests“ → im Browser auf dem Rechner des Nutzers abgefragt (`generator=embeddedin`, `geititle=Vorlage:Infobox_Pass`, `prop=coordinates|revisions`, 36 Anfragen). Neu bauen genauso.
  - Quellen der Startorte, der Reihe nach: eigene Punkte (`auffahrten-startpunkte.json`) → Verzeichnis-Liste (`anstiege-liste.json`) → `startorte-wikipedia.json`. Live-Abfrage bei Wikipedia (`passValleyTowns`) nur noch mit `CLIMB_SIDES.useWikipediaLive`.
  - **Kein Raten mehr:** Suche aus 6 Himmelsrichtungen + Sperrstellen aus (`CLIMB_SIDES.guessDirections: false`, Code bleibt). Knopf „Andere Auffahrten zeigen“ erscheint nur bei Anstiegen mit festen Startorten (`hasKnownStarts`); sonst genau ein Anstieg (vom Startort aus, wie vor Schritt 15). Zwischenspeicher `sides:v11:…`.
  - **Gleich nach der Suche ganz gemessen** (Wunsch des Nutzers nach Test ab Imst, 15.12.2026: Hahntennjoch erschien als Kat. 3 mit 3,3 km/296 Hm, Kühtai als Kat. 3 – abgeschnittene Stücke): `measureKnownSides` (app.js) rechnet nach `findClimbs` für jeden Anstieg mit festen Startorten `findClimbSides` und ersetzt den Listeneintrag durch die gewählte ganze Auffahrt. Mit Startorten zeigt `findClimbSides` NUR Auffahrten ab Startorten (die auf deiner Straße zuerst als „deine Anfahrt“, sonst die mit dem nächsten Fuß), nie das Suchstück. Bei ≥ 2 Auffahrten ist die Auswahl in der Liste immer offen; der Knopf schaltet nur die Karte („… auf der Karte vergleichen“). Getestet Imst/80 km: Hahntennjoch HC 13,9 km ab Imst + ab Elmen, Kühtai HC 17,8 km ab Oetz + ab Kematen, Piller Höhe 4,4 km ab Fließ (Wenns-Seite fehlt), Suche ca. 1–2 min beim ersten Mal, danach Zwischenspeicher.
  - Kleine Hügel (Auerberg, Hoher Peißenberg …) haben fast nie eine Pass-Infobox → Startpunkte von Hand in `auffahrten-startpunkte.json`. Hoher Peißenberg (vom Nutzer auf einem Bild markiert, 15.12.2026): ab Hohenpeißenberg 3,2 km/208 Hm (Kat. 3) und Waldstraße ab Peißenberg über Hochreuth 6,4 km/351 Hm (Kat. 2). Vom Nutzer geprüft und abgenommen (15.12.2026): Auerberg, Kühtai, Hahntennjoch – dort nichts mehr ändern.
- [x] **Schritt 15c – Auffahrten vorab berechnet** (Entscheidung des Nutzers, 15.12.2026): Auffahrten ab festen Startorten werden einmal in `data/auffahrten.json` gerechnet statt bei jeder Suche live.
  - Bauseite `auffahrten-bauen.html` (`js/anstiege/auffahrtenBuilder.js`): Warteschlange = alle Pässe mit festen Startorten (gleiche Regeln wie `wikiTowns`/`knownStartsOf` in climbSides.js: `pruefen` und `keinOrt` übersprungen), die in der quäldich-Datei stehen. Gemessen mit `knownStartSides` (gleiche Funktion wie die Planung) im Modus `strict` (jeder Fehler außer 404/„Ort nicht gefunden“ bricht ab, damit nichts still fehlt). Stand in eigener IndexedDB `col-auffahrten-bau`, fertige Pässe werden übersprungen, Fehler 429 → „Tageslimit erreicht – morgen weiter“. Knöpfe: Weiterrechnen, Anhalten, Datei herunterladen, vorhandene auffahrten.json einlesen, Entwurf verwerfen; Feld „Nur diese Pässe“ (TextIDs) zum Testen; Radtyp wählbar (Rennrad zuerst, Gravel getrennt). Anfragen heute werden im Browser gezählt (`orsUsage` in ors.js, `geocodeUsage` in geocode.js).
  - Umfang (15.12.2026): 646 Pässe, 1.195 Startorte → ca. 1.195 Routing- + 1.190 Ortssuche-Anfragen je Radtyp (Ortssuche-Kontingent ca. 1.000/Tag → mind. 2 Tage). Ca. 10 KB je Pass → fertige Datei etwa 6–8 MB.
  - Format: `{ format: "col-auffahrten", version: 1, builtAt, source, passes: { <TextID>: { name, lat, lon, starts, road: { builtAt, sides, notes }, gravel? } } }`. `sides` = Ergebnis von `knownStartSides` (Felder wie `analyseApproach` + `footPlace`, `startSource`; ohne id/osmId/name). `starts` = Fingerabdruck der Startorte (`startsFingerprint`): Ändern sie sich (z. B. neuer Punkt in auffahrten-startpunkte.json), gilt der Pass als nicht vorhanden → live rechnen, auf der Bauseite wieder „offen“.
  - Planung (`findClimbSides`): zuerst die Datei (`precomputedSidesFor`), dann Zwischenspeicher `sides:v11`, dann live. Pässe mit Startorten brauchen so keine ORS-Anfrage mehr (die Anfrage `wholeAscentFromYourRoute` wird erst nach dem Zweig für feste Startorte gestellt). Fehler 429 bei der Ortssuche bricht jetzt ab statt die Auffahrt still wegzulassen (geocode.js gibt `error.status` mit).
  - Probelauf 15.12.2026 (5 Pässe, 11 Routing- + 6 Ortssuche-Anfragen): Hoher Peißenberg, Auerberg, Hahntennjoch, Kühtaisattel, Piller Höhe – Werte identisch mit der Live-Rechnung (Hahntennjoch ab Imst 13,9 km/1.107 Hm + ab Elmen 15,0 km/939 Hm; Kühtai ab Oetz 17,8 km/1.241 Hm + ab Kematen 23,6 km/1.411 Hm; Hoher Peißenberg Waldstraße 6,4 km/351 Hm + ab Hohenpeißenberg 3,2 km/208 Hm). Suche Imst/80 km: für diese Pässe 0 Zusatzanfragen (nur Holzleitensattel und Fernpass noch live), Peißenberg/30 km: 1 Anfrage insgesamt.
- [ ] **Schritt 13 – Handy-Feinschliff:** Bedienung auf kleinen Bildschirmen testen und verbessern.
- [ ] **Später (optional):** Online-Datenbank mit Benutzerkonto; Schlüssel hinter einem eigenen kleinen Server verstecken; App veröffentlichen.

---

## Git-Regeln
- Nach jedem funktionierenden Schritt ein Commit mit kurzer deutscher Beschreibung („Schritt 2: Karte mit Startpunkt“).
- `js/config.js` und andere Dateien mit Schlüsseln niemals committen (steht in `.gitignore`).
- Hinweis: Das Projekt liegt in einem OneDrive-Ordner. Das funktioniert, aber OneDrive sollte nicht gleichzeitig mit Git-Befehlen synchronisieren „kämpfen“ – bei seltsamen Git-Fehlern zuerst OneDrive-Sync prüfen.
