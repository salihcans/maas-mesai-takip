/*
 * Maaş & Mesai Takip — Copyright (c) 2026 salihcans
 * https://github.com/salihcans/maas-mesai-takip
 * PolyForm Noncommercial 1.0.0: kaynak gösterilerek ticari olmayan kullanım serbesttir, ticari kullanım izne tabidir.
 */
// İSTATİSTİK ve TAZMİNAT / İŞSİZLİK sayfaları (Özet'in alt sayfaları)

const tip = (id, text) => `<p id="${id}" class="ks-tip" hidden>${esc(text)}</p>`;
const tipBtn = (id, label) => `<button type="button" class="ks-help" data-click="toggleTip('${id}')" id="${id}-b" aria-expanded="false" aria-controls="${id}" aria-label="${esc(label)}: açıklama">?</button>`;
function toggleTip(id) {
  const p = document.getElementById(id);
  p.hidden = !p.hidden;
  document.getElementById(id + '-b').setAttribute('aria-expanded', String(!p.hidden));
}

// ============================================================================
// İSTATİSTİK
// ============================================================================
window.Stats = (() => {
  let mode = 'ay';       // 'ay' | 'yil'
  let metric = 'net';    // 'net' | 'ot' | 'mins'
  const METRICS = { net: ['Ele geçen', v => moneyTRY(v)], ot: ['Mesai kazancı', v => moneyTRY(v)], mins: ['Mesai süresi', v => fmtHHMM(v)] };

  // Kişinin bütün ayları. İşe girişten önceki aylar sayılmaz, henüz gelmemiş aylar "tahmini"dir.
  function collect(user) {
    const years = new Set([curYear(), ...Object.keys(user.raw.years).map(Number)]);
    [...state.overtimes, ...state.extras, ...state.absences].forEach(x => { if (x.userId === user.id) years.add(yearOf(x.date)); });
    const min = Math.min(...years), max = Math.max(...years);
    const now = toISO(new Date()).slice(0, 7);
    const hired = user.raw.hireDate ? user.raw.hireDate.slice(0, 7) : '';
    const out = [];
    for (let y = min; y <= max; y++) {
      computeUserPayroll(userView(user.raw, y)).months.forEach(m => {
        const key = `${y}-${pad2(m.monthIdx + 1)}`;
        if (key < hired) return;
        out.push({ y, key, name: m.monthName, net: r2(m.eleGecenNet), ot: r2(m.otNet), mins: m.totalRawOTMins,
          cut: m.sgkIsci + m.issizlik + m.odenecekGV + m.odenecekDV + m.bes, future: key > now });
      });
    }
    return out;
  }

  const r2 = v => Math.round(v * 100) / 100;
  const same = (a, b) => Math.abs(a - b) < 0.01;
  const best = (list, k, dir = 1) => list.reduce((a, b) => (dir * (b[k] - a[k]) > 0.01 ? b : a));

  function card(title, item, k, list, label) {
    const ties = list.filter(x => same(x[k], item[k])).length - 1;
    const none = k !== 'net' && item[k] <= 0;
    const all = ties === list.length - 1 && list.length > 1;
    const val = k === 'mins' ? fmtHHMM(item[k]) : moneyTRY(item[k]);
    return `<div class="st-card"><span>${title}</span><strong>${none ? 'Kayıt yok' : all ? 'Hepsi aynı' : esc(label(item))}</strong>
      <em>${none ? '' : val}${!none && !all && ties > 0 ? ` <small>(${ties} dönem daha aynı)</small>` : ''}</em></div>`;
  }

  function ranking(list, label) {
    const rows = [...list].sort((a, b) => b[metric] - a[metric] || a.key.localeCompare(b.key));
    const top = Math.max(rows[0]?.[metric] || 0, 1);
    let rank = 0, prev = null;
    return `<ol class="st-rank">${rows.map((r, i) => {
      if (prev === null || !same(prev, r[metric])) rank = i + 1;
      prev = r[metric];
      const w = Math.max(0, Math.min(100, r[metric] / top * 100));
      return `<li><b class="${rank <= 3 && r[metric] > 0 ? 'top' : ''}">${rank}</b><div><div class="st-line"><span>${esc(label(r))}${r.future ? ' <i>tahmini</i>' : ''}</span><strong>${METRICS[metric][1](r[metric])}</strong></div><div class="st-bar"><div style="width:${w}%"></div></div></div></li>`;
    }).join('')}</ol>`;
  }

  function render(user) {
    const months = collect(user);
    const chips = `<div class="st-chips" role="group" aria-label="Sıralama ölçüsü">${Object.entries(METRICS).map(([k, [l]]) => `<button data-click="setStats('metric','${k}')" aria-pressed="${metric === k}">${l}</button>`).join('')}</div>`;
    const tabs = `<div class="st-tabs" role="group" aria-label="Dönem">${[['ay', `Aylar (${curYear()})`], ['yil', 'Yıllar']].map(([k, l]) => `<button data-click="setStats('mode','${k}')" aria-pressed="${mode === k}">${l}</button>`).join('')}</div>`;
    let body;

    if (mode === 'ay') {
      const list = months.filter(m => m.y === curYear());
      if (!list.length) return `${tabs}<div class="st-box st-empty">İşe giriş tarihiniz ${curYear()} yılından sonra. Üstten başka bir yıl seçin.</div>`;
      const label = m => m.name;
      const sum = k => list.reduce((s, m) => s + m[k], 0);
      const avg = sum('net') / list.length;
      const b = best(list, 'net');
      const diff = avg > 0 ? (b.net / avg - 1) * 100 : 0;
      body = `
        <div class="st-hero"><span>${curYear()} yılının en kazançlı ayı</span><strong>${same(b.net, best(list, 'net', -1).net) ? 'Bütün aylar aynı' : `${b.name}: ${moneyTRY(b.net)}`}</strong>
          <small>Aylık ortalama ${moneyTRY(avg)}${diff >= 0.1 ? `, bu ay ortalamanın %${fmtNum(diff, 1)} üstünde` : ''}</small></div>
        <div class="st-grid">
          ${card('En az kazanılan ay', best(list, 'net', -1), 'net', list, label)}
          ${card('En çok mesai yapılan ay', best(list, 'mins'), 'mins', list, label)}
          ${card('En yüksek mesai kazancı', best(list, 'ot'), 'ot', list, label)}
          ${card('En çok vergi ve SGK kesilen ay', best(list, 'cut'), 'cut', list, label)}
        </div>
        <div class="st-box"><h2>Aylar, çoktan aza</h2>${chips}${ranking(list, label)}</div>`;
    } else {
      const byYear = [...new Set(months.map(m => m.y))].map(y => {
        const ms = months.filter(m => m.y === y);
        const s = k => ms.reduce((t, m) => t + m[k], 0);
        return { y, key: String(y), net: s('net'), ot: s('ot'), mins: s('mins'), cut: s('cut'), n: ms.length, future: ms.some(m => m.future), top: best(ms, 'net') };
      });
      const label = r => String(r.y);
      const real = months.filter(m => !m.future);
      const pool = real.length ? real : months;
      const b = best(pool, 'net');
      const top10 = [...pool].sort((a, c) => c[metric] - a[metric] || a.key.localeCompare(c.key)).slice(0, 10);
      body = `
        <div class="st-hero"><span>Bugüne kadarki en kazançlı ayınız</span><strong>${b.name} ${b.y}: ${moneyTRY(b.net)}</strong><small>${byYear.length} yılın ${pool.length} ayı içinde</small></div>
        <div class="st-grid">
          ${card('En kazançlı yıl', best(byYear, 'net'), 'net', byYear, label)}
          ${card('En çok mesai yapılan yıl', best(byYear, 'mins'), 'mins', byYear, label)}
          ${card('En yüksek mesai kazancı', best(byYear, 'ot'), 'ot', byYear, label)}
          ${card('En çok vergi ve SGK kesilen yıl', best(byYear, 'cut'), 'cut', byYear, label)}
        </div>
        <div class="st-box"><h2>Yıllar, çoktan aza</h2>${chips}${ranking(byYear, label)}</div>
        <div class="st-box"><h2>Yıl yıl karşılaştırma</h2><div class="st-scroll"><table><thead><tr><th>Yıl</th><th>Aylık ortalama</th><th>En iyi ay</th><th>Mesai</th></tr></thead><tbody>
          ${[...byYear].reverse().map(r => `<tr><td>${r.y}</td><td>${moneyShort(r.net / r.n)}</td><td>${r.top.name}</td><td>${fmtHHMM(r.mins)}</td></tr>`).join('')}</tbody></table></div></div>
        <div class="st-box"><h2>Bütün zamanların en iyi 10 ayı</h2>${ranking(top10, m => `${m.name} ${m.y}`)}</div>`;
    }
    const notes = [];
    if (months.some(m => m.future && (mode === 'yil' || m.y === curYear()))) notes.push('"Tahmini" yazan dönemler henüz bitmedi, bugünkü ücretinize göre hesaplanır.');
    notes.push(user.raw.hireDate ? `İşe girişinizden (${fmtDateTR(user.raw.hireDate)}) önceki aylar sayılmaz.` : 'İşe giriş tarihinizi girerseniz önceki aylar sayılmaz.');
    return `${tabs}${body}<p class="st-note">${notes.join(' ')}</p>`;
  }

  function set(k, v) { if (k === 'mode') mode = v; else metric = v; renderAll(); }
  return { render, set };
})();

// ============================================================================
// KIDEM, İHBAR TAZMİNATI ve İŞSİZLİK MAAŞI
// ============================================================================
window.ExitCalc = (() => {
  // kidem / ihbar / issizlik: true, false veya açıklama metni (duruma bağlı)
  const REASONS = {
    isveren: ['İşveren çıkardı (haklı neden yok)', true, true, true],
    hakli: ['Haklı nedenle ben ayrıldım', true, false, true],
    istifa: ['İstifa ettim', false, false, false],
    sure: ['Belirli süreli sözleşmem yenilenmedi', true, false, true],
    emekli: ['Emeklilik', true, false, false],
    prim: ['15 yıl ve prim gününü doldurdum', true, false, false],
    evlilik: ['Evlilik (kadın çalışan, 1 yıl içinde)', true, false, false],
    askerlik: ['Askerlik', true, false, 'Askerlikte işsizlik maaşı hakkı kişiye göre değişebilir. İŞKUR\'a sorun, aşağıdaki tutar hak kazanırsanız geçerlidir.'],
    disiplin: ['İşveren haklı nedenle çıkardı (ahlak ve iyi niyet)', false, false, false]
  };
  const NOTICE = [[6, 2], [18, 4], [36, 6], [Infinity, 8]]; // aydan az: hafta (İş K. m.17)
  const DAYS = [[1080, 300], [900, 240], [600, 180]];       // prim günü: ödeme günü (4447 m.50)
  let f = { exit: '', reason: 'isveren', source: 'mevcut', gross: '', side: '', notice: 'hayir', prem: '', ceiling: '' };
  let owner = null; // başka kişiye geçilince kişiye özel alanlar temizlenir

  const D = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  const dayNo = d => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  const num = v => Math.max(0, Number(v) || 0);

  // Çalışma süresi, son gün dahil: tam yıl + artan ay/gün
  function tenure(hire, exit) {
    const a = D(hire), b = D(exit);
    b.setDate(b.getDate() + 1);
    const add = months => { const x = new Date(a.getFullYear(), a.getMonth() + months, 1); x.setDate(Math.min(a.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; };
    let months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
    while (months > 0 && add(months) > b) months--;
    const years = Math.floor(months / 12);
    return { months, years, restMonths: months % 12, restDays: dayNo(b) - dayNo(add(months)),
      total: years + (dayNo(b) - dayNo(add(years * 12))) / 365 };
  }

  function ceilingOn(iso) {
    const list = window.SEVERANCE_CEILINGS;
    const i = list.findLastIndex(x => x.from <= iso);
    const c = list[Math.max(i, 0)];
    const end = D(c.from); end.setMonth(end.getMonth() + 6);
    return { amount: c.amount, from: c.from, stale: i < 0 || D(iso) >= end };
  }

  // Ayrılıştan önceki son 4 tam ayın prime esas kazancı (SGK tavanıyla sınırlı)
  function lastFour(user, exit, hire) {
    const e = D(exit);
    const last = new Date(e.getFullYear(), e.getMonth() + 1, 0).getDate() === e.getDate();
    const cache = {}, out = [];
    for (let i = last ? 0 : 1; out.length < 4; i++) {
      const d = new Date(e.getFullYear(), e.getMonth() - i, 1);
      const key = toISO(d).slice(0, 7);
      if (key < hire.slice(0, 7)) break;
      const m = (cache[d.getFullYear()] ||= computeUserPayroll(userView(user.raw, d.getFullYear()))).months[d.getMonth()];
      out.push({ key, amount: m.sgkMatrah });
    }
    return out;
  }

  function compute(user) {
    const hire = user.raw.hireDate, exit = f.exit;
    if (!hire) return { error: 'Hesap için işe giriş tarihinizi girin.' };
    if (!isValidISO(exit) || exit < '2025-01-01' || exit > '2100-12-31') return { error: 'Ayrılış tarihini 2025 veya sonrası olarak seçin.' };
    if (exit < hire) return { error: 'Ayrılış tarihi işe girişten önce olamaz.' };
    const manual = f.source === 'elle';
    if (manual && !num(f.gross)) return { error: 'Aylık brüt ücretinizi yazın.' };

    const year = yearOf(exit), month = Number(exit.slice(5, 7)) - 1;
    const view = userView(user.raw, year);
    const gen = settingsOf(year);
    const pay = computeUserPayroll(view);
    const m = pay.months[month];
    // Saatlik çalışanda tazminat 30 günlük ücret üzerinden bulunur
    const base = manual ? num(f.gross) : view.workType === 'Saatlik Ücret' && m.normalHours > 0 ? m.baseGross / m.normalHours * gen.dailyHours * 30 : m.baseGross;
    const wage = base + num(f.side);
    const t = tenure(hire, exit);
    const [, okK, okI, okU] = REASONS[f.reason];
    const stamp = gen.stampTaxRate;

    const auto = ceilingOn(exit);
    const ceiling = num(f.ceiling) || auto.amount;
    const k = { ok: okK && t.years >= 1, why: !okK ? 'Seçtiğiniz ayrılma nedeninde kıdem tazminatı ödenmez.' : 'Kıdem tazminatı için aynı işverende en az 1 yıl çalışmak gerekir.' };
    k.base = Math.min(wage, ceiling);
    k.gross = k.base * t.total;
    k.stamp = k.gross * stamp;
    k.net = k.gross - k.stamp;

    const weeks = NOTICE.find(([lim]) => t.months < lim || (lim === 36 && t.months === 36 && t.restDays === 0))[1];
    const n = { weeks, ok: okI && f.notice === 'hayir', why: !okI ? (f.reason === 'istifa' ? `İstifada ihbar tazminatı ödenmez. Tersine, ${weeks} haftalık bildirim süresine uymazsanız işveren sizden ihbar tazminatı isteyebilir.` : 'Seçtiğiniz ayrılma nedeninde ihbar tazminatı ödenmez.') : `${weeks} haftalık ihbar süreniz kullandırıldığı için ayrıca tazminat ödenmez.` };
    n.gross = wage / 30 * 7 * weeks;
    const cum = manual ? Math.min(base, pay.ex.sgkTavan) * 0.85 * (month + 1) + Math.max(0, base - pay.ex.sgkTavan) * (month + 1) : m.cumGV;
    n.tax = cumTax(cum + n.gross, gen.brackets) - cumTax(cum, gen.brackets);
    n.stamp = n.gross * stamp;
    n.net = n.gross - n.tax - n.stamp;

    const four = manual ? [] : lastFour(user, exit, hire);
    const avg = manual ? Math.min(base, pay.ex.sgkTavan) : four.length ? four.reduce((s, x) => s + x.amount, 0) / four.length : Math.min(base, pay.ex.sgkTavan);
    const autoPrem = Math.min(1080, t.months * 30 + Math.min(30, t.restDays));
    const prem = f.prem === '' ? autoPrem : Math.min(1080, num(f.prem));
    const dur = DAYS.find(([min]) => prem >= min)?.[1] || 0;
    const retired = view.status === 'Emekli';
    const u = { avg, prem, autoPrem, days: dur, note: typeof okU === 'string' ? okU : '', ok: !!okU && !retired && dur > 0,
      why: retired ? 'Emekli çalışanlardan işsizlik sigortası primi kesilmez, işsizlik maaşı da ödenmez.' : !okU ? 'Seçtiğiniz ayrılma nedeninde işsizlik maaşı ödenmez.' : `Son 3 yılda en az 600 gün prim gerekir, hesapta ${prem} gün görünüyor. Başka işyerlerinde de çalıştıysanız toplam günü yazın.` };
    u.cap = gen.minWageGross * 0.8;
    u.raw = avg * 0.4;
    u.gross = Math.min(u.raw, u.cap);
    u.stamp = u.gross * stamp;
    u.net = u.gross - u.stamp;
    return { t, base, wage, manual, year, month, k, n, u, ceiling, auto, custom: num(f.ceiling) > 0, estimated: gen.legal.estimated };
  }

  // ---------------- Ekran ----------------
  const row = (l, v, cls = '') => `<div class="${cls}"><dt>${l}</dt><dd>${v}</dd></div>`;
  function box(title, r, amount, sub, rows) {
    return `<div class="st-box"><h2>${title}</h2>${r.ok ? `<div class="ex-amount"><strong>${amount}</strong><span>${sub}</span></div><dl class="ex-list">${rows}</dl>${r.note ? `<p class="ex-warn">${esc(r.note)}</p>` : ''}` : `<p class="ex-no">${esc(r.why)}</p>`}</div>`;
  }

  function results(user) {
    const r = compute(user);
    if (r.error) return `<div class="st-box st-empty">${esc(r.error)}</div>`;
    const { t, k, n, u } = r;
    const span = [t.years && `${t.years} yıl`, t.restMonths && `${t.restMonths} ay`, t.restDays && `${t.restDays} gün`].filter(Boolean).join(' ');
    const total = (k.ok ? k.net : 0) + (n.ok ? n.net : 0);
    const src = r.manual ? 'yazdığınız ücret' : `${MONTHS_TR[r.month]} ${r.year} ücretiniz`;
    const money = moneyTRY;
    const warns = [];
    if (k.ok && r.auto.stale && !r.custom) warns.push(`Bu tarih için kıdem tavanı uygulamada tanımlı değil. Son bilinen tavan (${fmtDateTR(r.auto.from)} sonrası: ${fmtTRY(r.auto.amount)}) kullanıldı, yeni tavan açıklanınca tutar değişebilir.`);
    if (n.ok && r.estimated) warns.push(`${r.year} vergi dilimleri kesinleşmedi, ihbar tazminatının vergisi değişebilir.`);
    return `
      <div class="st-hero"><span>Kıdem ve ihbar toplamı, elinize geçecek</span><strong>${money(total)}</strong><small>Çalışma süreniz ${span || '0 gün'}</small></div>
      ${warns.map(w => `<p class="ex-warn">${esc(w)}</p>`).join('')}
      <div class="ex-results">
      ${box('Kıdem tazminatı', k, money(k.net), 'net', [
        row('Hesaba esas aylık brüt', money(r.wage)), row(r.custom ? 'Tavan (sizin yazdığınız)' : 'Kıdem tavanı', fmtTRY(r.ceiling)),
        row(r.wage > r.ceiling ? 'Her yıl için (tavandan)' : 'Her yıl için', money(k.base)), row('Süre', `${fmtNum(t.total, 2)} yıl`),
        row('Brüt tazminat', money(k.gross)), row('Damga vergisi', '-' + money(k.stamp))].join(''))}
      ${box('İhbar tazminatı', n, money(n.net), 'net', [
        row('İhbar süresi', `${n.weeks} hafta`), row('Brüt tazminat', money(n.gross)), row('Gelir vergisi', '-' + money(n.tax)), row('Damga vergisi', '-' + money(n.stamp))].join(''))}
      ${box('İşsizlik maaşı', u, money(u.net), `ayda, ${u.days / 30} ay boyunca`, [
        row(r.manual ? 'Aylık brüt kazanç' : 'Son 4 ayın ortalama brütü', money(u.avg)), row("%40'ı", money(u.raw)), row("Üst sınır (brüt asgari ücretin %80'i)", fmtTRY(u.cap)),
        row('Damga vergisi', '-' + money(u.stamp)), row('Prim günü (son 3 yıl)', `${u.prem} gün`), row('Toplam ödeme', money(u.net * u.days / 30))].join(''))}
      </div>
      <p class="st-note">Kıdem ve ihbarda ${src} esas alındı. İşsizlik maaşı için son 120 gün hizmet akdiyle çalışmış olmak ve ayrıldıktan sonraki 30 gün içinde İŞKUR'a başvurmak gerekir. Kullanmadığınız yıllık izinlerin ücreti ayrıca ödenir, buraya dahil değildir. Sonuçlar bilgilendirme amaçlıdır, hukuki danışmanlık yerine geçmez.</p>`;
  }

  function field(id, label, help, input) {
    return `<div class="ex-field"><div class="ks-label"><label for="${id}">${label}</label>${tipBtn(id + '-t', label)}</div>${tip(id + '-t', help)}${input}</div>`;
  }
  function choice(id, k, label, help, opts) {
    return `<div class="ex-field"><div class="ks-label"><span>${label}</span>${tipBtn(id + '-t', label)}</div>${tip(id + '-t', help)}<div class="ks-choice" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" data-click="setExit('${k}','${v}')" aria-pressed="${f[k] === v}">${l}</button>`).join('')}</div></div>`;
  }

  function render(user) {
    if (owner !== user.id) { owner = user.id; f = { ...f, exit: f.exit || toISO(new Date()), gross: '', side: '', prem: '' }; }
    const auto = ceilingOn(isValidISO(f.exit) ? f.exit : toISO(new Date()));
    const n = (id, k, ph, step = '0.01') => `<input id="${id}" type="number" inputmode="decimal" min="0" step="${step}" value="${esc(f[k])}" placeholder="${esc(ph)}" data-change="setExit('${k}', this.value)" />`;
    return `<div class="split ex-page">
      <div class="st-box split-form">
        <h2>Bilgiler</h2>
        <div class="ex-two">
        ${field('ex-hire', 'İşe giriş tarihi', 'Bu işyerinde işe başladığınız gün. Kaydedilir, bir daha sormaz. SGK hizmet dökümünüzde yazar.', `<input id="ex-hire" type="date" max="${toISO(new Date())}" value="${user.raw.hireDate || ''}" data-change="setHireDate(this.value)" />`)}
        ${field('ex-exit', 'Ayrılış tarihi', 'İşten ayrıldığınız veya ayrılacağınız son gün. "Bugün ayrılsam ne olur?" diye görmek için bugünü bırakın. Bu bilgi kaydedilmez.', `<input id="ex-exit" type="date" min="2025-01-01" value="${f.exit}" data-change="setExit('exit', this.value)" />`)}
        </div>
        ${field('ex-reason', 'Ayrılma nedeni', 'Hangi haklarınız olduğunu bu belirler. Haklı nedenle ayrılma, ücretin ödenmemesi, sigortanın eksik yatması, taciz veya sağlık gibi İş Kanunu m.24\'teki durumlardır ve kanıt gerekir.', `<select id="ex-reason" data-change="setExit('reason', this.value)">${Object.entries(REASONS).map(([k, [l]]) => `<option value="${k}" ${f.reason === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
        ${choice('ex-src', 'source', 'Hangi ücretle hesaplansın?', 'Mevcut maaş bilgilerim: uygulamaya girdiğiniz ücret, mesai ve primlerden brüt tutar kendiliğinden bulunur. Kendim yazacağım: bordronuzdaki brüt ücreti yazarsınız.', [['mevcut', 'Mevcut maaş bilgilerim'], ['elle', 'Kendim yazacağım']])}
        ${f.source === 'elle' ? field('ex-gross', 'Aylık brüt ücret (₺)', 'Bordronuzdaki kesintilerden önceki aylık ücret. Fazla mesaiyi eklemeyin.', n('ex-gross', 'gross', 'Örn: 60000')) : ''}
        ${field('ex-side', 'Düzenli yan ödemeler, aylık brüt (₺)', 'Her ay düzenli aldığınız yol, yemek, yakacak gibi ödemeler tazminata eklenir. Yılda bir ödenen ikramiyeyi 12\'ye bölüp yazın. Fazla mesai eklenmez. Yoksa boş bırakın.', n('ex-side', 'side', 'Yoksa boş bırakın'))}
        ${choice('ex-notice', 'notice', 'İhbar süreniz kullandırıldı mı?', 'İşveren çıkışınızı 2 ile 8 hafta önceden yazılı bildirip bu sürede çalıştırdıysa Evet seçin. Hemen çıkardıysa veya parasını peşin ödeyecekse Hayır seçin.', [['hayir', 'Hayır'], ['evet', 'Evet']])}
        <div class="ex-two">
        ${field('ex-prem', 'Son 3 yıldaki prim günü', 'İşsizlik maaşının kaç ay ödeneceğini belirler: 600 gün 6 ay, 900 gün 8 ay, 1080 gün 10 ay. Boş bırakırsanız işe giriş tarihinizden hesaplanır. Önceki işyerlerinizdeki günler de sayılır, e-Devlet\'teki hizmet dökümünde yazar.', n('ex-prem', 'prem', 'Otomatik', '1'))}
        ${field('ex-ceil', 'Kıdem tavanı (₺)', 'Bir yıl için ödenebilecek en yüksek kıdem tazminatı. Ocak ve temmuzda değişir. Boş bırakırsanız uygulamadaki değer kullanılır, yeni tavan açıklandıysa buraya yazabilirsiniz.', n('ex-ceil', 'ceiling', fmtNum(auto.amount, 2)))}
        </div>
      </div>
      <div id="exit-results" class="ex-side">${results(user)}</div>
    </div>`;
  }

  function set(k, v) {
    if (!Object.hasOwn(f, k)) return;
    f[k] = String(v);
    // Yalnızca sonuçlar yenilenir, yazmakta olduğunuz alan kaybolmaz
    if (k === 'source' || k === 'notice') renderAll();
    else { const el = document.getElementById('exit-results'); if (el) el.innerHTML = results(getActiveUser()); }
  }
  return { render, set, compute };
})();

function setHireDate(v) {
  const u = getActiveUser().raw;
  if (v && !validHire(v)) { showToast('İşe giriş tarihi geçersiz'); return; }
  if (v) u.hireDate = v; else delete u.hireDate;
  saveState();
  const el = document.getElementById('exit-results');
  if (el) ExitCalc.set('exit', document.getElementById('ex-exit').value);
  showToast(v ? 'İşe giriş tarihi kaydedildi' : 'İşe giriş tarihi silindi');
}
