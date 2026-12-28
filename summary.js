// Podsumowanie: gdzie kończy się termin i kandydaci do „3 najlepszych”. Wspólne dla strony i skryptów.
const DAY = 86400000;
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const localTime = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const daysLeft = (deadline, today) => Math.round((Date.parse(deadline) - Date.parse(today)) / DAY);

// Czy można jeszcze wysłać: źródła podają tylko dzień, godzina zamknięcia (note.closesAt) pochodzi z treści ogłoszenia.
export function isOpen(o, now = new Date()) {
  if (!o.deadline) return true;
  const today = localDate(now);
  return o.deadline > today || (o.deadline === today && (!o.note?.closesAt || localTime(now) < o.note.closesAt));
}

// Oferty, na które warto jeszcze wysłać CV: bez ukrytych, już wysłanych, za nisko płatnych i wykluczonych słowem w tytule.
const worthIt = (o, now, minScore) => o.score >= minScore && o.locationOk && o.salaryOk !== false && !o.negative?.length
  && o.mark !== 'hidden' && o.mark !== 'applied' && isOpen(o, now);
const publicFirst = (a, b) => (b.sector === 'public') - (a.sector === 'public');

export function endingSoon(offers, { now = new Date(), days = 7, minScore = 55 } = {}) {
  const today = localDate(now);
  return offers.filter(o => o.deadline && worthIt(o, now, minScore) && daysLeft(o.deadline, today) <= days)
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || publicFirst(a, b) || b.score - a.score);
}

// Osobne pule, żeby liczne oferty prywatne z wysoką oceną nie wyparły budżetówki.
export function candidates(offers, { now = new Date(), minScore = 55, perSector = 12 } = {}) {
  const ok = offers.filter(o => worthIt(o, now, minScore)).sort((a, b) => b.score - a.score);
  return ['public', 'private'].flatMap(s => ok.filter(o => o.sector === s).slice(0, perSector));
}

// Gdzie wysłać: formularz, a bez niego strona ogłoszenia. Kontakt z ogłoszenia nie zawsze jest adresem do składania CV.
export function whereToSend(o) {
  const form = o.extra?.applyUrl || o.extra?.aplikuj;
  const paper = o.extra?.skladanie && o.extra.skladanie + (o.extra.decydujeWplyw ? ' (papierowo: liczy się data wpływu do urzędu)' : '');
  return { link: form || o.url, form: !!form, contact: o.extra?.kontakt || null, how: o.note?.how || paper || null };
}
