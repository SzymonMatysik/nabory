// Wspólne renderowanie arkusza CV (strona główna i widok do PDF).
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// ==tekst== w wersjach CV oznacza fragment zmieniony pod ofertę.
export const rich = s => esc(s).replace(/==(.+?)==/g, '<mark>$1</mark>');

export function sheet(cv) {
  return `<article class="sheet">
    <h1>${esc(cv.name)}</h1>
    ${cv.headline ? `<div class="headline">${rich(cv.headline)}</div>` : ''}
    <div class="contact">${(cv.contact || []).map(esc).join(' · ')}</div>
    ${cv.profile ? `<h2>Profil zawodowy</h2><p>${rich(cv.profile)}</p>` : ''}
    ${cv.skills?.length ? `<h2>Kluczowe kompetencje</h2><div class="skills">${cv.skills.map(s => `<div><b>${rich(s.label)}</b>${rich(s.items)}</div>`).join('')}</div>` : ''}
    <h2>Doświadczenie zawodowe</h2>
    ${(cv.experience || []).map(j => `<div class="job">
      <div class="job-head"><div><span class="job-role">${rich(j.role)}</span>: <span class="job-co">${esc(j.company)}</span></div><span class="job-period">${esc(j.period)}</span></div>
      <ul>${(j.bullets || []).map(b => `<li>${rich(b)}</li>`).join('')}</ul></div>`).join('')}
    ${cv.education?.length ? `<h2>Wykształcenie</h2>${cv.education.map(e => `<p>${rich(e)}</p>`).join('')}` : ''}
    ${cv.courses?.length ? `<h2>Kursy i szkolenia</h2><ul>${cv.courses.map(c => `<li>${rich(c)}</li>`).join('')}</ul>` : ''}
    ${cv.tools ? `<h2>Narzędzia</h2><p>${rich(cv.tools)}</p>` : ''}
    ${cv.languages ? `<h2>Języki</h2><p>${rich(cv.languages)}</p>` : ''}
    ${cv.clause ? `<div class="clause">${esc(cv.clause)}</div>` : ''}
  </article>`;
}

