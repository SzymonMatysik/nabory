// Nabory: frontend (bez frameworka).
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
import { sheet, esc, rich } from './cv-render.js';
import { autoVersion } from './cv-auto.js';
import { decryptBundle } from './cv-crypto.js';
const api = (p, o) => fetch(p, o).then(r => r.json());
// Tryb statyczny (GitHub Pages): dane z plików JSON, oznaczenia i dane osobowe tylko w przeglądarce.
const STATIC = document.documentElement.dataset.mode === 'static';
const safeId = id => id.replace(/[^a-z0-9_-]+/gi, '_');
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const data = {
  offers: () => api(STATIC ? 'data/offers.json' : '/api/offers'),
  meta: () => api(STATIC ? 'data/meta.json' : '/api/meta'),
  cv: () => STATIC ? Promise.resolve({ base: null, versions: [], locked: true }) : api('/api/cv'),
  // Ręczna wersja (jeśli jest) albo wersja automatyczna z bazowego CV.
  version: async id => {
    let r = STATIC ? (state.cv.bundle?.versions?.[id] ? { version: state.cv.bundle.versions[id] } : { error: 1 })
      : await api(`/api/cv/${encodeURIComponent(id)}`);
    if (!r.error) return r;
    const offer = state.offers.find(o => o.id === id || o.alsoIn?.some(x => x.id === id));
    if (!offer || !state.cv.base) return { error: 'Nie znaleziono oferty dla tego CV.' };
    return { version: autoVersion(state.cv.base, offer, state.keywords), offer };
  },
};
// Dane osobowe w CV: na stronie publicznej puste, uzupełniane lokalnie (nigdy nie wysyłane).
const ME_KEY = 'nabory-me';
function withMe(cv) {
  const me = store.get(ME_KEY, {});
  if (!me.name) return cv;
  return { ...cv, name: me.name,
    contact: [me.phone && `tel. ${me.phone}`, me.email].filter(Boolean).length ? [me.phone && `tel. ${me.phone}`, me.email].filter(Boolean) : cv.contact };
}
// Linki pochodzą z zewnętrznych stron: przepuszczamy tylko http(s).
const safeUrl = u => /^https?:\/\//i.test(String(u || '')) ? u : '#';

const SOURCE_NAMES = {};
const state = { offers: [], meta: null, cv: { base: null, versions: [] }, cvIds: new Set() };
const PREFS_KEY = 'nabory-prefs';

const fmtZl = n => n == null ? '' : n.toLocaleString('pl-PL') + ' zł';
const fmtDate = d => d ? `${d.slice(8, 10)}.${d.slice(5, 7)}` : '';
const daysTo = d => Math.round((new Date(d + 'T23:59:59') - new Date()) / 864e5);

/* ---------- Routing zakładek ---------- */
function route() {
  const [tab, sub] = (location.hash.slice(1) || 'oferty').split('/');
  const t = tab === 'cv' && $('#view-cv') ? 'cv' : 'oferty';
  $$('.tab').forEach(a => a.classList.toggle('active', a.dataset.tab === t));
  $('#view-oferty').hidden = t !== 'oferty';
  if ($('#view-cv')) $('#view-cv').hidden = t !== 'cv';
  if (t === 'cv') showCv(sub ? decodeURIComponent(sub) : (state.cv.versions[0]?.offerId || 'base'));
}
window.addEventListener('hashchange', route);

/* ---------- Filtry ---------- */
function readFilters() {
  return {
    sector: $('input[name=sector]:checked').value,
    dirs: $$('input[name=dir]:checked').map(i => i.value),
    modes: $$('input[name=mode]:checked').map(i => i.value),
    salary: $('#f-salary').checked,
    noSalary: $('#f-nosalary').checked,
    minScore: Number($('#f-score').value),
    sources: $$('#f-sources input:checked').map(i => i.value),
    allSources: $$('#f-sources input').length === 0,
    saved: $('#f-saved').checked,
    hidden: $('#f-hidden').checked,
    q: $('#q').value.trim().toLowerCase(),
    sort: $('#sort').value,
  };
}

function savePrefs() {
  const f = readFilters();
  try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...f, q: '' })); } catch {}
}
function loadPrefs() {
  let p; try { p = JSON.parse(localStorage.getItem(PREFS_KEY)); } catch {}
  if (!p) return;
  const r = $(`input[name=sector][value="${p.sector}"]`); if (r) r.checked = true;
  $$('input[name=dir]').forEach(i => i.checked = p.dirs?.includes(i.value) ?? true);
  $$('input[name=mode]').forEach(i => i.checked = p.modes?.includes(i.value) ?? true);
  $('#f-salary').checked = p.salary ?? true;
  $('#f-nosalary').checked = p.noSalary ?? true;
  $('#f-score').value = p.minScore ?? 25;
  $('#sort').value = p.sort || 'score';
  state.prefSources = p.sources;
}

function matches(o, f, ignoreSector = false) {
  if (!ignoreSector && f.sector !== 'all' && o.sector !== f.sector) return false;
  if (!f.dirs.includes(o.direction)) return false;
  const inCity = o.locationOk && !o.remote;
  if (!((inCity && f.modes.includes('city')) || (o.remote && f.modes.includes('remote')))) return false;
  if (f.salary && o.salaryOk === false) return false;
  if (!f.noSalary && o.salaryOk === null) return false;
  if (o.score < f.minScore) return false;
  if (!f.allSources && !f.sources.includes(o.source)) return false;
  if (f.saved && o.mark !== 'saved') return false;
  if (!f.hidden && o.mark === 'hidden') return false;
  if (f.q && !`${o.title} ${o.employer} ${o.location} ${o.requirements} ${o.duties}`.toLowerCase().includes(f.q)) return false;
  return true;
}

const SORTS = {
  score: (a, b) => b.score - a.score,
  deadline: (a, b) => (a.deadline || '9999') .localeCompare(b.deadline || '9999') || b.score - a.score,
  new: (a, b) => (b.published || b.firstSeen || '').localeCompare(a.published || a.firstSeen || ''),
  salary: (a, b) => (b.salaryMax ?? b.salaryMin ?? 0) - (a.salaryMax ?? a.salaryMin ?? 0),
};

/* ---------- Lista ofert ---------- */
function render() {
  const f = readFilters();
  savePrefs();
  $('#f-score-v').textContent = f.minScore;
  const base = state.offers.filter(o => matches(o, f, true));
  $('[data-n=sector-public]').textContent = base.filter(o => o.sector === 'public').length;
  $('[data-n=sector-private]').textContent = base.filter(o => o.sector === 'private').length;
  $('[data-n=sector-all]').textContent = base.length;

  const list = state.offers.filter(o => matches(o, f)).sort(SORTS[f.sort]);
  $('#tab-count-offers').textContent = list.length;
  const ol = $('#offers');
  ol.replaceChildren();
  if (!list.length) {
    ol.innerHTML = `<li class="empty">${state.offers.length ? 'Nic nie pasuje do filtrów. Spróbuj obniżyć próg dopasowania.' : 'Brak ofert w bazie. Kliknij „Odśwież oferty”.'}</li>`;
    return;
  }
  const frag = document.createDocumentFragment();
  for (const o of list.slice(0, 300)) frag.append(offerEl(o));
  ol.append(frag);
  $('#status').textContent = `${list.length} ofert${list.length > 300 ? ' (pokazano 300)' : ''} · ${f.sector === 'public' ? 'sektor budżetowy' : f.sector === 'private' ? 'sektor prywatny' : 'oba sektory'}`;
}

function offerEl(o) {
  const li = $('#tpl-offer').content.firstElementChild.cloneNode(true);
  li.dataset.id = o.id;
  if (o.mark === 'hidden') li.classList.add('is-hidden');
  const a = $('.offer-title', li);
  a.textContent = o.title; a.href = safeUrl(o.url);
  const isNew = o.firstSeen && (Date.now() - new Date(o.firstSeen)) < 36e5 * 30 && state.hadEarlierRun;
  if (isNew) a.insertAdjacentHTML('beforeend', '<span class="badge-new">nowa</span>');

  const sc = $('.score', li);
  sc.textContent = o.score + '%';
  sc.className = 'score ' + (o.score >= 70 ? 'good' : o.score >= 45 ? 'mid' : 'low');

  const parts = [esc(o.employer), esc(o.remote ? 'zdalnie' : o.location)];
  if (o.salaryMin || o.salaryMax) {
    const s = o.salaryMin && o.salaryMax ? `${fmtZl(o.salaryMin)}–${fmtZl(o.salaryMax)}` : o.salaryMin ? `od ${fmtZl(o.salaryMin)}` : `do ${fmtZl(o.salaryMax)}`;
    parts.push(o.salaryOk === false ? `<span class="below" title="poniżej minimum">${s}</span>` : s + ' brutto');
  } else parts.push('<i>pensja nie podana</i>');
  if (o.deadline) {
    const d = daysTo(o.deadline);
    parts.push(d <= 5 ? `<span class="soon">do ${fmtDate(o.deadline)} (${d <= 0 ? 'dziś' : d + ' dni'})</span>` : `do ${fmtDate(o.deadline)}`);
  }
  $('.offer-meta', li).innerHTML = parts.filter(Boolean).join(' · ');
  $('.offer-why', li).textContent = o.matched.length ? `Pasuje: ${o.matched.slice(0, 6).join(', ')}` : '';
  const src = $('.offer-source', li);
  const also = [...new Set((o.alsoIn || []).map(x => SOURCE_NAMES[x.source] || x.source))];
  src.textContent = `${o.sector === 'public' ? 'Budżetowe' : 'Prywatne'} · ${SOURCE_NAMES[o.source] || o.source}${also.length ? ` (też: ${also.join(', ')})` : ''}`;
  if (o.sector === 'private') src.classList.add('private');

  const cvId = [o.id, ...(o.alsoIn || []).map(x => x.id)].find(id => state.cvIds.has(id));
  const c = $('.act-cv', li);
  if ($('#view-cv')) { c.hidden = false; c.href = `#cv/${encodeURIComponent(cvId || o.id)}`; c.textContent = cvId ? 'CV gotowe →' : 'CV →'; if (!cvId) c.classList.add('auto'); }
  const save = $('.act-save', li), hide = $('.act-hide', li);
  if (o.mark === 'saved') { save.classList.add('on'); save.textContent = 'zapisane ★'; }
  if (o.mark === 'hidden') hide.textContent = 'przywróć';
  save.onclick = () => mark(o, o.mark === 'saved' ? null : 'saved');
  hide.onclick = () => mark(o, o.mark === 'hidden' ? null : 'hidden');
  $('.act-details', li).onclick = () => {
    const d = $('.offer-details', li);
    if (d.hidden && !d.innerHTML) {
      const req = o.extra?.requiredText, opt = o.extra?.optionalText;
      d.innerHTML = [
        req ? `<h5>Wymagania niezbędne</h5>${esc(req)}` : o.requirements ? `<h5>Wymagania</h5>${esc(o.requirements)}` : '',
        opt ? `<h5>Wymagania dodatkowe</h5>${esc(opt)}` : '',
        o.duties ? `<h5>Zakres obowiązków</h5>${esc(o.duties)}` : '',
        o.salaryText ? `<h5>Wynagrodzenie (z ogłoszenia)</h5>${esc(o.salaryText)}` : '',
      ].join('') || '<i>Brak treści w źródle. Otwórz ogłoszenie.</i>';
    }
    d.hidden = !d.hidden;
  };
  return li;
}

async function mark(o, status) {
  if (STATIC) {
    const marks = store.get('nabory-marks', {});
    if (status) marks[o.id] = status; else delete marks[o.id];
    store.set('nabory-marks', marks);
    o.mark = status; render(); return;
  }
  await api(`/api/offers/${encodeURIComponent(o.id)}/mark`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
  o.mark = status;
  render();
}

function renderSources() {
  const counts = {};
  for (const o of state.offers) counts[o.source] = (counts[o.source] || 0) + 1;
  const box = $('#f-sources');
  box.innerHTML = state.meta.runs.map(r => {
    const checked = !state.prefSources || state.prefSources.includes(r.source) ? 'checked' : '';
    const err = r.error ? ` title="Błąd: ${esc(r.error)}" style="color:var(--accent)"` : '';
    return `<label${err}><input type="checkbox" value="${esc(r.source)}" ${checked}> ${esc(SOURCE_NAMES[r.source] || r.source)} <span class="n">${r.error ? '!' : counts[r.source] || 0}</span></label>`;
  }).join('');
}

/* ---------- Zakładka CV ---------- */
function renderCvList() {
  if (!$('#view-cv')) return;
  $('#tab-count-cv').textContent = state.cv.versions.length || '';
  $('#cv-versions').innerHTML = state.cv.versions.length ? state.cv.versions.map(v => `
    <a class="cv-link" href="#cv/${encodeURIComponent(v.offerId)}" data-id="${esc(v.offerId)}">
      ${v.score != null ? `<span class="pct">${v.score}%</span>` : ''}<b>${esc(v.offerTitle)}</b>
      <small>${esc(v.employer)}${v.deadline ? ' · do ' + fmtDate(v.deadline) : ''}</small>
    </a>`).join('') : `<p class="cv-summary"><i>${state.cv.locked ? 'Wpisz hasło, żeby zobaczyć wersje.' : 'Jeszcze brak. Kliknij „CV →” przy dowolnej ofercie.'}</i></p>`;
}

async function showCv(id) {
  $$('.cv-link').forEach(a => a.classList.toggle('active', a.dataset.id === id));
  const main = $('#cv-main');
  if (STATIC && state.cv.locked) return showUnlock(main, id);
  if (id === 'base') {
    const b = state.cv.base;
    main.innerHTML = b ? `<div class="cv-toolbar"><h2>Wersja bazowa</h2>${pdfButton('base')}</div>${meForm()}${sheet(withMe(b))}`
      : '<p class="empty">Brak bazowego CV (cv/base.json).</p>';
    wireCv(main, 'base', b);
    return;
  }
  main.innerHTML = '<p class="status">Wczytuję…</p>';
  const r = await data.version(id);
  if (r.error) { main.innerHTML = `<p class="empty">${esc(r.error)}</p>`; return; }
  const v = r.version, o = r.offer || v.offer;
  if (v.auto) $$('.cv-link').forEach(a => a.classList.remove('active'));
  const cov = v.coverage || [];
  const n = s => cov.filter(c => c.status === s).length;
  const ICON = { met: '✓', partial: '~', missing: '✗' };
  main.innerHTML = `
    <div class="cv-toolbar">
      <h2>${esc(v.offer.title)}</h2>
      <a class="btn ghost" href="${esc(safeUrl(o.url))}" target="_blank" rel="noopener">Ogłoszenie ↗</a>
      <label class="act"><input type="checkbox" id="show-marks" checked> pokaż zmiany</label>
      ${pdfButton(id, v.auto)}
    </div>
    ${v.auto ? '<p class="auto-note">Wersja automatyczna, ułożona z CV bazowego pod słowa z ogłoszenia. Przejrzyj ją przed wysłaniem.</p>' : ''}
    <p class="cv-summary">${esc(v.offer.employer)}${v.offer.deadline ? ' · termin: ' + esc(v.offer.deadline) : ''} · wygenerowano ${new Date(v.createdAt).toLocaleDateString('pl-PL')}</p>
    <div class="cv-panels">
      <div class="panel">
        <h3>Pokrycie wymagań: ${n('met')} ✓ · ${n('partial')} ~ · ${n('missing')} ✗</h3>
        <table class="cov">${cov.map(c => `<tr class="${c.status}"><td>${ICON[c.status]}</td>
          <td><span class="req">${esc(c.req)}</span> ${c.type === 'optional' ? '<span class="opt">dodatkowe</span>' : ''}
          <span class="ev">${esc(c.evidence)}</span></td></tr>`).join('')}</table>
      </div>
      <div class="panel">
        <h3>Co zmieniłem i dlaczego</h3>
        <ul>${(v.changes || []).map(c => `<li>${esc(c)}</li>`).join('')}</ul>
        ${v.tips?.length ? `<h3 style="margin-top:14px">Przed wysłaniem</h3><ul>${v.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      </div>
    </div>
    ${meForm()}
    ${sheet(withMe(v.cv))}`;
  $('#show-marks').onchange = e => main.classList.toggle('no-marks', !e.target.checked);
  wireCv(main, id, v.cv, v.offer);
}

const pdfButton = (id, auto) => STATIC || auto ? `<button class="btn" data-pdf>Pobierz PDF</button>` : `<a class="btn" href="/api/cv/${encodeURIComponent(id)}/pdf" download>Pobierz PDF</a>`;

const UNLOCK_KEY = 'nabory-cv-pass';
function showUnlock(main, id) {
  main.innerHTML = `<form class="unlock panel" autocomplete="on">
    <h3>CV jest zabezpieczone hasłem</h3>
    <p class="cv-summary">Dane są zaszyfrowane i odszyfrowują się tylko w tej przeglądarce.</p>
    <input type="password" name="password" placeholder="Hasło" autocomplete="current-password" required>
    <label class="act"><input type="checkbox" name="remember"> zapamiętaj na tym urządzeniu</label>
    <button class="btn">Otwórz</button>
    <p class="unlock-err" hidden>Złe hasło.</p>
  </form>`;
  const f = $('form', main);
  f.onsubmit = async e => {
    e.preventDefault();
    const ok = await unlock(f.password.value, f.remember.checked);
    if (ok) showCv(id); else $('.unlock-err', main).hidden = false;
  };
}

async function unlock(password, remember) {
  try {
    const enc = await fetch('data/cv.enc.json').then(r => r.json());
    const bundle = await decryptBundle(enc, password);
    state.cv = { base: bundle.base, versions: bundle.list, bundle, locked: false };
    state.keywords = bundle.keywords;
    state.cvIds = new Set(bundle.list.map(v => v.offerId));
    try { (remember ? localStorage : sessionStorage).setItem(UNLOCK_KEY, password); } catch {}
    renderCvList(); render();
    return true;
  } catch { return false; }
}

function meForm() {
  if (!STATIC) return '';
  const me = store.get(ME_KEY, {});
  return `<details class="panel me">
    <summary>Zmień dane kontaktowe w CV <small>(opcjonalnie, zapisywane tylko w tej przeglądarce)</small></summary>
    <div class="me-row">
      <input name="name" placeholder="Imię i nazwisko" value="${esc(me.name || '')}">
      <input name="phone" placeholder="Telefon" value="${esc(me.phone || '')}">
      <input name="email" placeholder="E-mail" value="${esc(me.email || '')}">
    </div></details>`;
}

function wireCv(main, id, cv, offer) {
  $$('.me input', main).forEach(inp => inp.onchange = () => {
    const me = store.get(ME_KEY, {}); me[inp.name] = inp.value.trim(); store.set(ME_KEY, me);
    $('.sheet', main).outerHTML = sheet(withMe(cv));
  });
  const btn = $('[data-pdf]', main);
  if (btn) btn.onclick = () => downloadPdf(withMe(cv), offer, btn);
}

// PDF w przeglądarce (html2pdf ładowany dopiero przy pierwszym kliknięciu).
let html2pdfLoading;
async function downloadPdf(cv, offer, btn) {
  btn.disabled = true; btn.textContent = 'Tworzę PDF…';
  try {
    html2pdfLoading ??= new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
      s.onload = ok; s.onerror = fail; document.head.append(s);
    });
    await html2pdfLoading;
    const box = document.createElement('div');
    box.className = 'pdf-render no-marks';
    box.innerHTML = sheet(cv);
    document.body.append(box);
    const org = offer ? '_' + offer.employer.split(/[—(,]/)[0].trim().replace(/\s+/g, '_').slice(0, 40) : '';
    const name = `CV_${(cv.name || 'CV').replace(/\s+/g, '_')}${org}.pdf`;
    await window.html2pdf().set({
      margin: [12, 12, 12, 12], filename: name, image: { type: 'jpeg', quality: 0.96 },
      html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: 'mm', format: 'a4' },
      pagebreak: { mode: ['css', 'legacy'], avoid: ['.job-head', 'li', 'h2'] },
    }).from(box.firstElementChild).save();
    box.remove();
  } catch (e) {
    alert('Nie udało się utworzyć PDF. Użyj Cmd+P → Zapisz jako PDF.');
  } finally { btn.disabled = false; btn.textContent = 'Pobierz PDF'; }
}

/* ---------- Start ---------- */
async function load() {
  const [offers, meta, cv] = await Promise.all([data.offers(), data.meta(), data.cv()]);
  if (STATIC) { const marks = store.get('nabory-marks', {}); for (const o of offers) o.mark = marks[o.id] || null; }
  state.offers = offers; state.meta = meta; state.cv = cv;
  Object.assign(SOURCE_NAMES, meta.sourceNames);
  state.cvIds = new Set(cv.versions.map(v => v.offerId));
  state.keywords = meta.profile.keywords;
  if (STATIC) { let p; try { p = sessionStorage.getItem(UNLOCK_KEY) || localStorage.getItem(UNLOCK_KEY); } catch {} if (p && !(await unlock(p, !!localStorage.getItem(UNLOCK_KEY)))) { try { localStorage.removeItem(UNLOCK_KEY); sessionStorage.removeItem(UNLOCK_KEY); } catch {} } }
  state.hadEarlierRun = offers.some(o => o.firstSeen && (Date.now() - new Date(o.firstSeen)) > 36e5 * 30);
  $('#min-netto').textContent = meta.profile.salary.minNetto.toLocaleString('pl-PL');
  const last = meta.runs.map(r => r.finished).sort().pop();
  $('#dateline').textContent = new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' }) +
    (last ? ` · oferty z ${new Date(last).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}` : '');
  renderSources();
  renderCvList();
  render();
  route();
}

async function refresh() {
  const b = $('#refresh');
  b.disabled = true; b.textContent = 'Pobieram…';
  $('#status').textContent = 'Pobieram oferty ze wszystkich źródeł. To może potrwać 1–3 minuty.';
  try {
    const r = await api('/api/refresh', { method: 'POST' });
    const bad = r.results.filter(x => x.error);
    await load();
    if (bad.length) $('#status').textContent += ` · nie udało się: ${bad.map(x => x.source).join(', ')}`;
  } finally { b.disabled = false; b.textContent = 'Odśwież oferty'; }
}

$('#filters').addEventListener('input', render);
$('#toggle-filters').addEventListener('click', e => {
  const open = $('#filters').classList.toggle('open');
  e.currentTarget.setAttribute('aria-expanded', open);
});
$('#q').addEventListener('input', render);
$('#sort').addEventListener('change', render);
if (STATIC) $('#refresh').remove(); else $('#refresh').addEventListener('click', refresh);
loadPrefs();
load();
