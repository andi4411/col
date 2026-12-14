// Datenschicht: speichert Routen und Ordner dauerhaft im Browser.
//
// Technik: IndexedDB, die eingebaute Datenbank des Browsers (viel Platz, auch für Hunderte Routen).
// WICHTIG: Der Rest der App greift NUR über diese Funktionen auf gespeicherte Daten zu.
// Alle Funktionen sind "async" – so kann man später eine Online-Datenbank mit Benutzerkonto
// dahinterhängen, ohne den Rest der App umzubauen.
//
// Datenmodell:
//   Route:  { id, name, createdAt, updatedAt, start{lat,lon,name}, wishDistanceKm, wishTime,
//             plan{coordinates, distanceM, ascentM, climbs, distanceVerdict, detourNote},
//             stats{distanceM, ascentM, climbCount} }
//   Ordner: { id, name, createdAt, updatedAt, dateFrom?, dateTo?, items:[{ routeId, day }] }
//           → Routen werden nur per id verknüpft (nicht kopiert); Reihenfolge von items = Sortierung.
//   Geschafft: { id, doneAt } – Häkchen im Reiter „Anstiege“ (id = Anstieg aus data/anstiege.json)
//   Anstiege-Ordner: { id, name, createdAt, updatedAt, dateFrom?, dateTo?, climbIds:[…] } – nur Verknüpfung per id

const DB_NAME = 'rennrad-roadbook';
// Version 2: Tabelle climbsDone · Version 3: Tabelle climbFolders (vorhandene Daten bleiben unverändert)
const DB_VERSION = 3;
const ROUTES = 'routes';
const FOLDERS = 'folders';
const DONE = 'climbsDone';
const CLIMB_FOLDERS = 'climbFolders';

export const EXPORT_FORMAT = 'rennrad-roadbook-sicherung';
const EXPORT_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('Dieser Browser kann keine Daten dauerhaft speichern (IndexedDB fehlt).'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(ROUTES)) db.createObjectStore(ROUTES, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(FOLDERS)) db.createObjectStore(FOLDERS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(DONE)) db.createObjectStore(DONE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(CLIMB_FOLDERS)) db.createObjectStore(CLIMB_FOLDERS, { keyPath: 'id' });
      };
      request.onblocked = () => reject(new Error('Speicher wird gerade aktualisiert. Bitte andere offene COL-Tabs schließen und die Seite neu laden.'));
      request.onsuccess = () => {
        const db = request.result;
        // Öffnet ein anderer Tab eine neuere Version, diese Verbindung freigeben
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => reject(new Error(`Speicher konnte nicht geöffnet werden: ${request.error?.message || 'unbekannt'}`));
    });
    // Browser bitten, die Daten nicht automatisch zu löschen, wenn der Platz knapp wird
    navigator.storage?.persist?.().catch(() => {});
  }
  return dbPromise;
}

// Führt eine Aktion in einer Transaktion aus und wartet, bis alles geschrieben ist.
async function run(storeNames, mode, action) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Speichern abgebrochen.'));
    const stores = Object.fromEntries([].concat(storeNames).map((n) => [n, tx.objectStore(n)]));
    Promise.resolve(action(stores)).then((value) => { result = value; }, (error) => {
      try { tx.abort(); } catch { /* schon beendet */ }
      reject(error);
    });
  });
}

function req(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function newId(prefix) {
  const random = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

const byNewest = (a, b) => (b.createdAt || '').localeCompare(a.createdAt || '');

// ---------- Routen ----------

export async function listRoutes() {
  const routes = await run(ROUTES, 'readonly', (s) => req(s[ROUTES].getAll()));
  return routes.sort(byNewest);
}

export async function getRoute(id) {
  return run(ROUTES, 'readonly', (s) => req(s[ROUTES].get(id)));
}

// Neue Route (ohne id) bekommt eine id; vorhandene wird überschrieben. Gibt die gespeicherte Route zurück.
export async function saveRoute(route) {
  const now = new Date().toISOString();
  const saved = { ...route, id: route.id || newId('route'), createdAt: route.createdAt || now, updatedAt: now };
  await run(ROUTES, 'readwrite', (s) => req(s[ROUTES].put(saved)));
  return saved;
}

export async function renameRoute(id, name) {
  const route = await getRoute(id);
  if (!route) throw new Error('Route nicht gefunden.');
  return saveRoute({ ...route, name });
}

export async function duplicateRoute(id) {
  const route = await getRoute(id);
  if (!route) throw new Error('Route nicht gefunden.');
  const { id: _old, createdAt: _c, updatedAt: _u, ...rest } = route;
  return saveRoute({ ...rest, name: `${route.name} (Kopie)` });
}

// Löscht die Route und entfernt sie aus allen Ordnern.
export async function deleteRoute(id) {
  await run([ROUTES, FOLDERS], 'readwrite', async (s) => {
    await req(s[ROUTES].delete(id));
    const folders = await req(s[FOLDERS].getAll());
    for (const folder of folders) {
      if (folder.items.some((item) => item.routeId === id)) {
        folder.items = folder.items.filter((item) => item.routeId !== id);
        await req(s[FOLDERS].put(folder));
      }
    }
  });
}

// ---------- Ordner ----------

export async function listFolders() {
  const folders = await run(FOLDERS, 'readonly', (s) => req(s[FOLDERS].getAll()));
  return folders.sort(byNewest);
}

export async function getFolder(id) {
  return run(FOLDERS, 'readonly', (s) => req(s[FOLDERS].get(id)));
}

export async function saveFolder(folder) {
  const now = new Date().toISOString();
  const saved = {
    items: [],
    ...folder,
    id: folder.id || newId('folder'),
    createdAt: folder.createdAt || now,
    updatedAt: now,
  };
  await run(FOLDERS, 'readwrite', (s) => req(s[FOLDERS].put(saved)));
  return saved;
}

// Löscht nur den Ordner – die Routen darin bleiben erhalten.
export async function deleteFolder(id) {
  await run(FOLDERS, 'readwrite', (s) => req(s[FOLDERS].delete(id)));
}

// Route in einen Ordner legen (nur Verknüpfung) oder herausnehmen
export async function setRouteInFolder(folderId, routeId, inFolder) {
  const folder = await getFolder(folderId);
  if (!folder) throw new Error('Ordner nicht gefunden.');
  const has = folder.items.some((item) => item.routeId === routeId);
  if (inFolder && !has) folder.items.push({ routeId, day: null });
  if (!inFolder && has) folder.items = folder.items.filter((item) => item.routeId !== routeId);
  return saveFolder(folder);
}

// ---------- Geschaffte Anstiege (Reiter „Anstiege“) ----------

// Gibt eine Map id → doneAt zurück
export async function listDoneClimbs() {
  const rows = await run(DONE, 'readonly', (s) => req(s[DONE].getAll()));
  return new Map(rows.map((r) => [r.id, r.doneAt]));
}

// Häkchen setzen (done = true) oder entfernen
export async function setClimbDone(id, done) {
  await run(DONE, 'readwrite', (s) => req(done
    ? s[DONE].put({ id, doneAt: new Date().toISOString() })
    : s[DONE].delete(id)));
}

// ---------- Anstiege-Ordner (Reiter „Anstiege“, getrennt von den Routen-Ordnern) ----------

export async function listClimbFolders() {
  const folders = await run(CLIMB_FOLDERS, 'readonly', (s) => req(s[CLIMB_FOLDERS].getAll()));
  return folders.sort(byNewest);
}

export async function saveClimbFolder(folder) {
  const now = new Date().toISOString();
  const saved = {
    climbIds: [],
    ...folder,
    id: folder.id || newId('climbfolder'),
    createdAt: folder.createdAt || now,
    updatedAt: now,
  };
  await run(CLIMB_FOLDERS, 'readwrite', (s) => req(s[CLIMB_FOLDERS].put(saved)));
  return saved;
}

// Löscht nur den Ordner – Häkchen „geschafft“ bleiben erhalten
export async function deleteClimbFolder(id) {
  await run(CLIMB_FOLDERS, 'readwrite', (s) => req(s[CLIMB_FOLDERS].delete(id)));
}

// Anstieg in einen Ordner legen (nur Verknüpfung per id) oder herausnehmen
export async function setClimbInFolder(folderId, climbId, inFolder) {
  const folder = await run(CLIMB_FOLDERS, 'readonly', (s) => req(s[CLIMB_FOLDERS].get(folderId)));
  if (!folder) throw new Error('Ordner nicht gefunden.');
  const has = folder.climbIds.includes(climbId);
  if (inFolder && !has) folder.climbIds.push(climbId);
  if (!inFolder && has) folder.climbIds = folder.climbIds.filter((id) => id !== climbId);
  return saveClimbFolder(folder);
}

// ---------- Sicherung ----------

export async function exportAll() {
  const [routes, folders, done, climbFolders] = await Promise.all([
    listRoutes(), listFolders(), listDoneClimbs(), listClimbFolders(),
  ]);
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    routes,
    folders,
    // optional: ältere Sicherungen haben diese Felder nicht
    climbsDone: [...done].map(([id, doneAt]) => ({ id, doneAt })),
    climbFolders,
  };
}

// Prüft eine Sicherungsdatei und gibt { routes, folders, climbsDone, climbFolders } zurück
// (oder wirft einen verständlichen Fehler).
export function validateBackup(data) {
  if (!data || data.format !== EXPORT_FORMAT) {
    throw new Error('Das ist keine Sicherungsdatei von COL.');
  }
  if (data.version > EXPORT_VERSION) {
    throw new Error('Die Sicherung stammt aus einer neueren Version der App.');
  }
  const routes = Array.isArray(data.routes) ? data.routes : [];
  const folders = Array.isArray(data.folders) ? data.folders : [];
  const climbsDone = Array.isArray(data.climbsDone) ? data.climbsDone : [];
  const climbFolders = Array.isArray(data.climbFolders) ? data.climbFolders : [];
  for (const r of routes) {
    if (typeof r.id !== 'string' || typeof r.name !== 'string' || !Array.isArray(r.plan?.coordinates)) {
      throw new Error('Die Sicherung enthält eine beschädigte Route.');
    }
  }
  for (const f of folders) {
    if (typeof f.id !== 'string' || typeof f.name !== 'string' || !Array.isArray(f.items)) {
      throw new Error('Die Sicherung enthält einen beschädigten Ordner.');
    }
  }
  for (const d of climbsDone) {
    if (typeof d.id !== 'string') throw new Error('Die Sicherung enthält einen beschädigten Anstieg.');
  }
  for (const f of climbFolders) {
    if (typeof f.id !== 'string' || typeof f.name !== 'string' || !Array.isArray(f.climbIds)) {
      throw new Error('Die Sicherung enthält einen beschädigten Anstiege-Ordner.');
    }
  }
  return { routes, folders, climbsDone, climbFolders };
}

// Ergänzt die vorhandenen Daten. Einträge mit gleicher id werden durch die Sicherung ersetzt.
export async function importAll(data) {
  const { routes, folders, climbsDone, climbFolders } = validateBackup(data);
  await run([ROUTES, FOLDERS, DONE, CLIMB_FOLDERS], 'readwrite', async (s) => {
    for (const r of routes) await req(s[ROUTES].put(r));
    for (const f of folders) await req(s[FOLDERS].put(f));
    for (const d of climbsDone) await req(s[DONE].put({ id: d.id, doneAt: d.doneAt || null }));
    for (const f of climbFolders) await req(s[CLIMB_FOLDERS].put(f));
  });
  return { routes: routes.length, folders: folders.length, climbsDone: climbsDone.length, climbFolders: climbFolders.length };
}
