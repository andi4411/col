// Zwischenspeicher für bereits berechnete Ergebnisse (z. B. Anstiege).
// Spart Anfragen an die Dienste, wenn man denselben Startort erneut sucht.
// Das ist KEIN Speicher für Routen/Ordner – dafür kommt später storage.js.

const PREFIX = 'roadbook-cache:';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // eine Woche

export function readCache(key, maxAgeMs = MAX_AGE_MS) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (Date.now() - entry.savedAt > maxAgeMs) {
      localStorage.removeItem(PREFIX + key);
      return null;
    }
    return entry.value;
  } catch {
    return null;
  }
}

export function writeCache(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), value }));
  } catch {
    // Speicher voll o. Ä. – dann eben ohne Zwischenspeicher
  }
}
