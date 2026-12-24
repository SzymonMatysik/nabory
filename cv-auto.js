// Automatyczna wersja CV pod ofertę (w przeglądarce, bez AI): wybiera i układa punkty z bazowego CV
// według słów z ogłoszenia, zaznacza dopasowania i szacuje pokrycie wymagań.
// Nie dopisuje niczego, czego nie ma w bazowym CV.

const lc = s => String(s || '').toLowerCase();

export function autoVersion(base, offer, keywordsByWeight) {
  const stems = Object.entries(keywordsByWeight || {}).flatMap(([w, list]) => list.map(s => ({ s: s.toLowerCase(), w: Number(w) })));
  const offerText = lc([offer.title, offer.requirements, offer.duties, offer.extra?.requiredText, offer.extra?.optionalText].join(' '));
  const wanted = stems.filter(k => offerText.includes(k.s));
  const scoreText = t => wanted.reduce((n, k) => n + (lc(t).includes(k.s) ? k.w : 0), 0);
  const mark = t => {
    let out = t;
    for (const k of [...wanted].sort((a, b) => b.s.length - a.s.length)) {
      // zaznacz całe słowo zawierające rdzeń (tylko pierwsze wystąpienie w punkcie)
      const re = new RegExp(`([\\p{L}\\d_-]*${k.s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\p{L}\\d_-]*)`, 'iu');
      if (!/==/.test(out.match(re)?.[0] || '')) out = out.replace(re, '==$1==');
    }
    return out.replace(/====/g, '');
  };

  // Doświadczenie: w każdej pracy najtrafniejsze punkty; prace ułożone wg trafności (przy remisie — chronologicznie).
  const jobs = base.experience.map((j, idx) => {
    const bullets = j.bullets.map(b => ({ b, sc: scoreText(b) })).sort((a, b) => b.sc - a.sc);
    const keep = Math.max(2, Math.min(idx === 0 ? 7 : 5, bullets.filter(x => x.sc > 0).length));
    return { ...j, idx, sc: bullets.slice(0, keep).reduce((n, x) => n + x.sc, 0), bullets: bullets.slice(0, keep).map(x => x.sc > 0 ? mark(x.b) : x.b) };
  });
  const order = [...jobs].sort((a, b) => (b.sc - a.sc) || (a.idx - b.idx));
  const moved = order.some((j, i) => j.idx !== i);
  const skills = [...base.skills].map(s => ({ ...s, sc: scoreText(s.label + ' ' + s.items) }))
    .sort((a, b) => b.sc - a.sc).map(({ sc, ...s }) => sc > 0 ? { ...s, items: mark(s.items) } : s);
  const courses = (base.courses || []).filter(c => scoreText(c) > 0);

  const isPublic = offer.sector === 'public';
  const org = (offer.employer || '').split(/[—(]/)[0].trim();
  const cv = {
    ...base,
    profile: mark(base.profile),
    skills,
    experience: order.map(({ idx, sc, ...j }) => j),
    courses: courses.length ? courses : base.courses,
    clause: isPublic && org
      ? `Wyrażam zgodę na przetwarzanie moich danych osobowych zawartych w dokumentach aplikacyjnych przez ${org} w celu przeprowadzenia bieżącego naboru, zgodnie z art. 6 ust. 1 lit. a RODO.`
      : base.clause,
  };

  // Pokrycie wymagań: każda linia wymagań → czy jej słowa kluczowe występują w CV.
  const cvText = lc(JSON.stringify(base));
  const reqLines = splitLines(offer.extra?.requiredText || offer.requirements).map(r => ({ r, type: 'required' }))
    .concat(splitLines(offer.extra?.optionalText).map(r => ({ r, type: 'optional' })));
  const coverage = reqLines.slice(0, 18).map(({ r, type }) => {
    const ks = stems.filter(k => lc(r).includes(k.s));
    const hit = ks.filter(k => cvText.includes(k.s));
    let status = 'partial', evidence = 'Brak słów kluczowych do automatycznej oceny. Sprawdź samodzielnie.';
    if (/wykształceni.*wyższ|studia wyższe|licencjat/i.test(r)) { status = 'met'; evidence = 'Licencjat: finanse i rachunkowość.'; }
    else if (/obywatelstw|niekaraln|pełn\w* zdolno|pełni praw|art\.?\s*6/i.test(r)) { status = 'met'; evidence = 'Potwierdzane oświadczeniem dołączonym do aplikacji.'; }
    else if (/angielsk/i.test(r)) { status = 'met'; evidence = 'Angielski B2.'; }
    else if (/(\d+)[\s-]*(lat|letni|roczn)/i.test(r) && /doświadcz|staż/i.test(r)) {
      const yrs = Number(r.match(/(\d+)[\s-]*(lat|letni|roczn)/i)[1]);
      status = yrs <= 4 ? 'met' : yrs <= 6 ? 'partial' : 'missing';
      evidence = `Wymagane ${yrs} lat. W CV ok. 6 lat pracy, w tym ok. 4,5 roku w księgowości i rozliczeniach. Sprawdź, jaki rodzaj stażu jest liczony.`;
    } else if (ks.length) {
      status = hit.length === ks.length ? 'met' : hit.length ? 'partial' : 'missing';
      evidence = hit.length ? `W CV: ${hit.map(k => k.s).join(', ')}` : `W CV brak: ${ks.map(k => k.s).join(', ')}`;
    } else if (/ustaw|przepis|kodeks|rozporządz|ordynacj/i.test(r)) {
      status = 'missing'; evidence = 'Znajomość przepisów. W CV nie ma dowodu, trzeba się przygotować przed testem lub rozmową.';
    }
    return { req: r, type, status, evidence };
  });

  const changes = [
    'Wersja automatyczna (bez AI): ułożona w przeglądarce na podstawie słów z ogłoszenia.',
    wanted.length ? `Słowa z ogłoszenia, które są też w CV: ${wanted.slice(0, 12).map(k => k.s).join(', ')}.` : 'Ogłoszenie ma mało treści (np. tylko PDF lub skan), więc dopasowanie jest słabe. Otwórz ogłoszenie i porównaj ręcznie.',
    moved ? 'Kolejność doświadczenia zmieniona: najpierw prace, które najbardziej pasują do ogłoszenia.' : 'Kolejność doświadczenia bez zmian (chronologiczna).',
    'W każdej pracy zostały najtrafniejsze punkty, resztę pominięto.',
    isPublic ? `Klauzula RODO z nazwą pracodawcy (${org}).` : 'Klauzula RODO jak w CV bazowym.',
  ];
  const tips = [
    offer.deadline ? `Termin: ${offer.deadline}.` : 'Sprawdź termin składania dokumentów w ogłoszeniu.',
    isPublic ? 'Budżetówka: dołącz oświadczenia (obywatelstwo, niekaralność, pełnia praw) i kopie dokumentów potwierdzających staż i wykształcenie.' : 'Przejrzyj nagłówek i profil, bo w wersji automatycznej są takie jak w CV bazowym.',
  ];

  return {
    auto: true, offerId: offer.id, createdAt: new Date().toISOString(), cv, coverage, changes, tips,
    offer: { id: offer.id, title: offer.title, employer: offer.employer, sector: offer.sector, deadline: offer.deadline, url: offer.url, score: offer.score },
  };
}

function splitLines(text) {
  return String(text || '').split(/\n|•|;\s|(?:^|\s)-\s|\s\d{1,2}[.)]\s/)
    .map(s => s.replace(/^[\s\-–•*\d.)]+/, '').trim())
    .filter(s => s.length > 8 && s.length < 400 && !/^(niezbędne|dodatkowe|wymagania)[:\s]*$/i.test(s));
}
