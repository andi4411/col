// Zeitraum und Tage eines Ordners (gemeinsam genutzt von App und Roadbook-Druckseite).

export const dateFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dayFmt = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });

// "2026-05-12" → Datum (ohne Zeitzonen-Verschiebung)
export function parseDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function periodDays(folder) {
  if (!folder.dateFrom || !folder.dateTo) return 0;
  const days = Math.round((parseDate(folder.dateTo) - parseDate(folder.dateFrom)) / 86400000) + 1;
  return Math.min(Math.max(days, 0), 60);
}

export function periodText(folder) {
  if (folder.dateFrom && folder.dateTo) return `${dateFmt.format(parseDate(folder.dateFrom))} – ${dateFmt.format(parseDate(folder.dateTo))}`;
  if (folder.dateFrom) return `ab ${dateFmt.format(parseDate(folder.dateFrom))}`;
  if (folder.dateTo) return `bis ${dateFmt.format(parseDate(folder.dateTo))}`;
  return '';
}

// "Tag 3" – mit Zeitraum zusätzlich das Datum, z. B. "Tag 3 · Mi., 14.05."
export function dayLabel(folder, day) {
  if (!folder.dateFrom) return `Tag ${day}`;
  const date = parseDate(folder.dateFrom);
  date.setDate(date.getDate() + day - 1);
  return `Tag ${day} · ${dayFmt.format(date)}`;
}
