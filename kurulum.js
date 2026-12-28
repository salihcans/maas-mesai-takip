/*
 * Maaş & Mesai Takip — Copyright (c) 2026 salihcans
 * https://github.com/salihcans/maas-mesai-takip
 * PolyForm Noncommercial 1.0.0: kaynak gösterilerek ticari olmayan kullanım serbesttir, ticari kullanım izne tabidir.
 */
// İLK KURULUM SİHİRBAZI
// Hiç kayıt girilmemişse kendiliğinden açılır. Ayarlar'dan yeniden başlatılırsa kayıtlara dokunmaz,
// yalnızca seçili kişinin bilgilerini ve çalışma kurallarını günceller.
window.Setup = (() => {
  const DONE_KEY = 'maas_kurulum';
  const root = () => document.getElementById('setup');
  const MULTS = [['weekday', 'Hafta içi'], ['weekend', 'Hafta tatili'], ['holiday', 'Resmi tatil'], ['religious', 'Bayram'], ['night', 'Gece / özel']];

  let isOpen = false;
  let fresh = false;   // hiç kayıt yok: örnek personelin yerine geçer
  let step = 0;        // 0: karşılama
  let d = {};          // verilen yanıtlar
  let help = new Set();
  let notice = '';

  const done = () => { try { return !!localStorage.getItem(DONE_KEY); } catch (e) { return true; } };
  const setDone = () => { try { localStorage.setItem(DONE_KEY, '1'); } catch (e) {} };
  const hourly = () => d.workType === 'Saatlik Ücret';

  // Uygulama ilk açıldığı haliyle mi duruyor?
  function untouched() {
    const pack = x => { const { settings, users, overtimes, extras, absences, leaves } = normalizeState(x); return JSON.stringify([settings, users, overtimes, extras, absences, leaves]); };
    const year = Number(Object.keys(state.users[0].years)[0]);
    return pack(getData()) === pack(getDefaultState(year));
  }

  // ---------------- Sorular ----------------
  // type: text | number | choice | select. Her sorunun "?" açıklaması vardır.
  const STEPS = [
    { title: 'Sizi tanıyalım', fields: [
      { k: 'name', type: 'text', label: 'Adınız', ph: 'Örn: Personel 1', help: 'Uygulamada görünecek ad. Gerçek adınızı yazmanız gerekmez, takma ad da olur. Bilgileriniz uygulamayı geliştiren kişiye gönderilmez.' },
      { k: 'dept', type: 'text', label: 'Bölüm veya göreviniz', opt: true, ph: 'Örn: Üretim', help: 'Yalnızca bilgi amaçlıdır, hesabı etkilemez.' },
      { k: 'hireDate', type: 'date', label: 'İşe giriş tarihiniz', opt: true, help: 'Şu anki işyerinizde işe başladığınız gün. Kıdem ve ihbar tazminatı ile işsizlik maaşı hesabında kullanılır. SGK hizmet dökümünüzde yazar, bilmiyorsanız sonra da girebilirsiniz.' },
      { k: 'year', type: 'select', label: 'Hangi yıldan başlayacaksınız?', show: () => fresh, opts: () => yearList().map(y => [String(y), String(y)]), help: 'Her yılın asgari ücreti, vergi dilimleri ve tatilleri ayrıdır. Geçmiş kayıtlarınızı da girecekseniz en eski yılı seçin. Girdiğiniz bilgiler sonraki yıllara kendiliğinden geçer.' }
    ] },
    { title: 'Ücretiniz', fields: [
      { k: 'workType', type: 'choice', label: 'Ücretiniz nasıl hesaplanıyor?', opts: () => [['Aylık Maaş', 'Aylık maaş'], ['Saatlik Ücret', 'Saat ücreti']], help: 'Her ay aynı maaşı alıyorsanız Aylık maaş, çalıştığınız saate göre ödeme alıyorsanız Saat ücreti seçin.' },
      { k: 'agreementType', type: 'choice', label: 'Söylenen ücret net mi, brüt mü?', opts: () => [['Net', 'Net (elime geçen)'], ['Brüt', 'Brüt (bordrodaki)']], help: 'Net, vergi ve SGK kesildikten sonra banka hesabınıza yatan tutardır. Brüt, kesintilerden önceki tutardır ve bordronuzda yazar.' },
      { k: 'baseWage', type: 'number', label: () => (hourly() ? '1 saatlik ücretiniz (₺)' : 'Aylık ücretiniz (₺)'), step: '0.01', ph: () => (hourly() ? 'Örn: 350' : 'Örn: 45000'), help: 'Fazla mesai, prim, yol ve yemek hariç ücretiniz. Yıl içinde zam alırsanız 12 Ay sayfasında zam ayına yeni ücreti yazabilirsiniz.' },
      { k: 'otMethod', type: 'choice', label: 'Mesainiz nasıl ödeniyor?', opts: () => [['Direkt Net', 'Net ücret üzerinden'], ['Yasal Bordro', 'Bordroda, kesintili']], help: 'Net ücret üzerinden: net saat ücretiniz katsayıyla çarpılır ve kesinti yapılmadan eklenir. Bordroda, kesintili: brüt hesaplanır, vergi ve SGK düşülür. Bordronuzda fazla mesai brüt tutar olarak yazıyorsa ikincisini seçin.' }
    ] },
    { title: 'Çalışma düzeniniz', fields: [
      { k: 'weekHoliday', type: 'select', label: 'Hafta tatiliniz hangi gün?', opts: () => WEEK_HOLIDAY_OPTIONS.map(o => [o, o === 'Cumartesi / Pazar' ? 'Cumartesi ve Pazar' : o]), help: 'Çalışmadığınız günler. Bu günlerde yaptığınız mesai hafta tatili katsayısıyla hesaplanır ve bu günler izninizden düşülmez.' },
      { k: 'normalHoursMode', type: 'choice', label: 'Aylık çalışma saatiniz nasıl sayılıyor?', show: hourly, opts: () => [['Takvim Günü (28/30/31)', 'Ayın gününe göre'], ['Sabit (225)', 'Her ay 225 saat']], help: 'Ayın gününe göre: 31 günlük ayda 31 günlük, 28 günlük ayda 28 günlük ücret hesaplanır. Her ay 225 saat: bütün aylar aynı sayılır.' },
      { k: 'dailyHours', type: 'number', label: 'Günlük normal çalışma saati', step: '0.5', help: 'Emin değilseniz 7,5 bırakın. Haftalık 45 saatin 6 güne bölünmüş halidir, bordrolardaki 225 saat de 30 gün × 7,5 saattir. Tatilde çalışılan tam gün ve devamsızlık hesabında kullanılır.' }
    ] },
    { title: 'Fazla mesai', fields: [
      { k: 'multMode', type: 'choice', label: 'Mesai katsayılarınız', opts: () => [['yasal', 'Yasal katsayılar'], ['ozel', 'İşyerimde farklı']], help: 'Katsayı, maaşınıza ek olarak ödenecek saat ücretinin çarpanıdır. Yasal katsayılarda hafta içi ve hafta tatili 1,5, resmi tatil ve bayram 1, gece 1,25 alınır. Tatil günü katsayısı 1 olur, çünkü o günün ücreti maaşınızın içinde zaten vardır.' },
      ...MULTS.map(([m, label]) => ({ k: 'm_' + m, type: 'number', half: true, label, step: '0.05', show: () => d.multMode === 'ozel', help: {
        weekday: 'Normal iş gününde yaptığınız fazla mesai. İş Kanunu\'na göre en az 1,5.',
        weekend: 'Hafta tatili gününde yaptığınız çalışma.',
        holiday: 'Yılbaşı, 23 Nisan, 1 Mayıs, 19 Mayıs, 15 Temmuz, 30 Ağustos ve 29 Ekim. 1 yazarsanız maaşınıza bir günlük ücret daha eklenir.',
        religious: 'Ramazan ve Kurban Bayramı günleri. İşyeriniz bayramda daha çok ödüyorsa buraya yazın, örneğin 2.',
        night: 'Mesai kaydında "Gece / Özel" türünü seçtiğinizde kullanılır.'
      }[m] })),
      { k: 'holidayFullDay', type: 'choice', label: 'Tatilde birkaç saat çalışırsanız tam gün mü ödeniyor?', opts: () => [['evet', 'Evet, tam gün'], ['hayir', 'Hayır, saat kadar']], help: 'İş Kanunu\'na göre tatil günü çalışılırsa süre kısa olsa da bir günlük ücret ödenir. Bu yüzden Evet önerilir. Günlük süreyi aşan kısım ayrıca fazla mesai sayılır.' }
    ] },
    { title: 'İzin ve kesintiler', fields: [
      { k: 'annualLeave', type: 'number', label: 'Yıllık izin hakkınız (gün)', step: '1', help: 'İş Kanunu\'ndaki en az süreler: 1–5 yıl çalışanlara 14 gün, 5 yıldan fazla çalışanlara 20 gün, 15 yıl ve üzerinde 26 gün. 18 yaş ve altı ile 50 yaş ve üstü için en az 20 gündür. Sözleşmenizde daha fazlası varsa onu yazın. İlk yılınız dolmadıysa 0 yazın.' },
      { k: 'carriedLeave', type: 'number', label: 'Önceki yıldan kalan izin (gün)', opt: true, step: '0.5', min: -366, ph: 'Yoksa boş bırakın', help: 'Geçen yıldan kullanmadığınız günler. Bilmiyorsanız boş bırakın, sonra düzeltebilirsiniz.' },
      { k: 'excludeWeek', type: 'choice', label: 'İzindeyken hafta tatili günleri izninizden sayılıyor mu?', opts: () => [['hayir', 'Hayır, sayılmıyor'], ['evet', 'Evet, sayılıyor']], help: 'İş Kanunu\'na göre izne denk gelen hafta tatili ve resmi tatiller izin gününden sayılmaz. Emin değilseniz Hayır seçin.' },
      { k: 'status', type: 'choice', label: 'Emekli olarak mı çalışıyorsunuz?', opts: () => [['Normal', 'Hayır'], ['Emekli', 'Evet']], help: 'Emekli çalışanların SGK kesinti oranı farklıdır.' },
      { k: 'bes', type: 'choice', label: 'Maaşınızdan BES kesiliyor mu?', opts: () => [['hayir', 'Hayır'], ['evet', 'Evet']], help: 'Bireysel Emeklilik Sistemi. İşverenler çalışanları otomatik olarak dahil edebilir. Bordronuzda "BES" kesintisi varsa Evet seçin.' }
    ] }
  ];
  const LAST = STEPS.length + 1; // kontrol ekranı
  const visible = s => s.fields.filter(f => !f.show || f.show());
  const text = v => (typeof v === 'function' ? v() : v);

  function readCurrent() {
    const u = getActiveUser();
    const g = settingsOf();
    d = {
      name: fresh ? '' : u.name, dept: fresh ? '' : u.dept, hireDate: fresh ? '' : u.raw.hireDate || '', year: String(curYear()),
      workType: u.workType, agreementType: u.agreementType, baseWage: fresh ? '' : String(u.baseWage), otMethod: u.otMethod,
      weekHoliday: u.weekHoliday, normalHoursMode: fresh ? 'Takvim Günü (28/30/31)' : u.normalHoursMode, dailyHours: String(g.dailyHours),
      multMode: MULTS.every(([m]) => g.multipliers[m] === LEGAL_MULTIPLIERS[m]) ? 'yasal' : 'ozel',
      holidayFullDay: g.holidayFullDay ? 'evet' : 'hayir',
      annualLeave: String(u.annualLeave), carriedLeave: u.carriedAuto ? '' : String(u.carriedLeave),
      excludeWeek: g.excludeWeekHolidayInLeave ? 'hayir' : 'evet', status: u.status, bes: u.bes ? 'evet' : 'hayir'
    };
    MULTS.forEach(([m]) => { d['m_' + m] = String(g.multipliers[m]); });
  }

  // ---------------- Yanıtları uygulama ----------------
  const RULES = { baseWage: [0.01, 1e9, 'Ücretinizi yazın'], dailyHours: [0.5, 24, 'Günlük saat 0,5 ile 24 arasında olmalı'], annualLeave: [0, 366, 'İzin hakkı 0 ile 366 arasında olmalı'], carriedLeave: [-366, 1000, 'Kalan izin geçersiz'] };
  function problem(s) {
    for (const f of visible(s)) {
      const v = String(d[f.k] ?? '').trim();
      if (f.k === 'name' && !v) return [f.k, 'Adınızı veya bir takma ad yazın'];
      if (f.type === 'date' && v && (!validHire(v) || v > toISO(new Date()))) return [f.k, 'İşe giriş tarihi bugünden sonra olamaz'];
      if (f.type !== 'number' || (f.opt && !v)) continue;
      const [min, max, msg] = RULES[f.k] || [0, 10, 'Katsayı 0 ile 10 arasında olmalı'];
      if (!v || !(Number(v) >= min && Number(v) <= max)) return [f.k, msg];
    }
    return null;
  }

  function terms() {
    return {
      workType: d.workType, agreementType: d.agreementType, baseWage: Number(d.baseWage), otMethod: d.otMethod,
      normalHoursMode: hourly() ? d.normalHoursMode : fresh ? 'Sabit (225)' : getActiveUser().normalHoursMode,
      weekHoliday: d.weekHoliday, status: d.status, bes: d.bes === 'evet',
      annualLeave: Number(d.annualLeave), carriedLeave: d.carriedLeave.trim() === '' ? null : Number(d.carriedLeave)
    };
  }
  function rules() {
    return {
      multipliers: Object.fromEntries(MULTS.map(([m]) => [m, d.multMode === 'yasal' ? LEGAL_MULTIPLIERS[m] : Number(d['m_' + m])])),
      holidayFullDay: d.holidayFullDay === 'evet', dailyHours: Number(d.dailyHours), excludeWeekHolidayInLeave: d.excludeWeek === 'hayir'
    };
  }

  // Yalnızca gerçekten değişen ayar o yıla yazılır
  function applyTo(target) {
    const before = state;
    state = target;
    try {
      const now = settingsOf();
      Object.entries(rules()).forEach(([k, v]) => { if (JSON.stringify(v) !== JSON.stringify(now[k])) setSetting(k, v); });
      const u = getActiveUser().raw;
      u.name = d.name.trim();
      u.dept = d.dept.trim() || 'Genel';
      if (d.hireDate) u.hireDate = d.hireDate; else delete u.hireDate;
      const t = terms();
      const cur = userView(u);
      if (cur.carriedAuto) cur.carriedLeave = null;
      if (Object.keys(t).some(k => t[k] !== cur[k])) Object.assign(editableTerms(u), t);
      return state;
    } finally { state = before; }
  }
  function draft() {
    if (!fresh) return applyTo(structuredClone(state));
    const s = getDefaultState(Number(d.year));
    s.users.length = 1;
    s.hideAmounts = state.hideAmounts;
    return applyTo(s);
  }
  // Kontrol ekranı için ocak ayının sonucu, uygulamanın kendi hesabıyla
  function preview() {
    const before = state;
    state = { ...draft(), overtimes: [], extras: [], absences: [], leaves: [] };
    try { return computeUserPayroll(getActiveUser()).months[0]; } finally { state = before; }
  }

  function finish() {
    state = draft();
    if (fresh) lastDataJSON = '{}'; // örnek kişiler için "silme öncesi" yedeği alınmasın
    state.activeTab = 'dashboard';
    close();
    saveState();
    renderAll();
    window.scrollTo(0, 0);
    showToast('Kurulum tamamlandı');
  }

  // ---------------- Ekran ----------------
  function fieldHTML(f) {
    const id = 'ks-' + f.k;
    const label = esc(text(f.label));
    const open = help.has(f.k);
    const val = esc(d[f.k] ?? '');
    const hid = `${id}-yardim`;
    let input;
    if (f.type === 'choice') {
      input = `<div class="ks-choice" role="group" aria-labelledby="${id}-l">${f.opts().map(([v, l]) => `<button type="button" data-set="${f.k}" data-val="${esc(v)}" aria-pressed="${d[f.k] === v}">${esc(l)}</button>`).join('')}</div>`;
    } else if (f.type === 'select') {
      input = `<select id="${id}" data-field="${f.k}">${f.opts().map(([v, l]) => `<option value="${esc(v)}" ${d[f.k] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    } else {
      input = `<input id="${id}" data-field="${f.k}" type="${f.type}" value="${val}" ${f.type === 'number' ? `step="${f.step}" min="${f.min ?? 0}" inputmode="${f.min < 0 ? 'text' : 'decimal'}"` : f.type === 'date' ? `min="1950-01-01" max="${toISO(new Date())}"` : 'maxlength="80" autocomplete="off"'} placeholder="${esc(text(f.ph) || '')}" />`;
    }
    return `<div class="ks-field${f.half ? ' half' : ''}">
      <div class="ks-label">${f.type === 'choice' ? `<span id="${id}-l">${label}</span>` : `<label id="${id}-l" for="${id}">${label}${f.opt ? ' <small>(isteğe bağlı)</small>' : ''}</label>`}
        <button type="button" class="ks-help" data-help="${f.k}" aria-expanded="${open}" aria-controls="${hid}" aria-label="${label}: açıklama">?</button></div>
      <p id="${hid}" class="ks-tip" ${open ? '' : 'hidden'}>${esc(f.help)}</p>
      ${input}
    </div>`;
  }

  function startHTML() {
    return `<div class="ks-start">
      <img src="logo.svg" alt="" width="84" height="84" />
      <h2 tabindex="-1">Hoş geldiniz</h2>
      <p>Birkaç soruyla uygulamayı size göre ayarlayalım. Yaklaşık 2 dakika sürer.</p>
      <button type="button" class="ks-main" data-go="new">Kuruluma başla</button>
      <div class="ks-or"><span>Daha önce kullandıysanız</span></div>
      ${window.Drive ? `<button type="button" class="ks-alt" data-go="drive"><strong>Google Drive ile giriş yap</strong><span>Drive'ınızdaki kayıtlar bu cihaza gelir.</span></button>` : ''}
      <button type="button" class="ks-alt" data-go="file"><strong>Cihazdan yükle</strong><span>Daha önce indirdiğiniz JSON yedeğini seçin.</span></button>
      <button type="button" class="ks-skip" data-go="skip">Kurulumu atla, örnek bilgilerle gez</button>
      <p class="ks-priv">Bilgileriniz bu cihazda kalır. Drive'a bağlanırsanız yalnızca kendi Drive'ınıza da kaydedilir.</p>
    </div>`;
  }

  function checkHTML() {
    const m = preview();
    const opt = (k, v = d[k]) => STEPS.flatMap(s => s.fields).find(f => f.k === k).opts().find(o => o[0] === v)?.[1] || v;
    const rows = [
      [1, 'Ad', d.name.trim()], [1, 'İşe giriş', d.hireDate ? fmtDateTR(d.hireDate) : 'Girilmedi'], [1, 'Yıl', d.year],
      [2, hourly() ? 'Saat ücreti' : 'Aylık ücret', `${fmtTRY(Number(d.baseWage))} ${d.agreementType.toLocaleLowerCase('tr')}`], [2, 'Mesai ödemesi', opt('otMethod')],
      [3, 'Hafta tatili', opt('weekHoliday')], [3, 'Günlük saat', fmtNum(Number(d.dailyHours), 1)],
      [4, 'Katsayılar', d.multMode === 'yasal' ? 'Yasal' : MULTS.map(([k, l]) => `${l} ${fmtNum(Number(d['m_' + k]), 2)}`).join(', ')],
      [5, 'İzin hakkı', `${d.annualLeave} gün${Number(d.carriedLeave) ? ` + ${fmtNum(Number(d.carriedLeave), 1)} devreden` : ''}`],
      [5, 'Emekli / BES', `${d.status === 'Emekli' ? 'Evet' : 'Hayır'} / ${d.bes === 'evet' ? 'Evet' : 'Hayır'}`]
    ];
    return `<h2 tabindex="-1">Her şey doğru mu?</h2>
      <div class="ks-result"><span>Ocak ${esc(d.year)} için elinize geçecek</span><strong>${fmtTRY(m.eleGecenNet)}</strong><small>Brüt ${fmtTRY(m.baseGross)}, mesai ve ek ödeme hariç</small></div>
      <dl class="ks-list">${rows.map(([s, k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd><button type="button" data-step="${s}" aria-label="${k}: değiştir">Değiştir</button></div>`).join('')}</dl>
      <p class="ks-priv">Hepsini sonra üstteki adınızdan ve Ayarlar sayfasından değiştirebilirsiniz.</p>`;
  }

  function render(focus = true) {
    const el = root();
    const top = step === 0 ? '' : `<div class="ks-top"><div><span>${step === LAST ? 'Kontrol' : `Adım ${step} / ${STEPS.length}`}</span><button type="button" data-go="exit">${fresh ? 'Başa dön' : 'Kapat'}</button></div><div class="ks-bar"><i data-w="${Math.round(step / LAST * 100)}"></i></div></div>`;
    const s = STEPS[step - 1];
    const body = step === 0 ? startHTML() : step === LAST ? checkHTML()
      : `<h2 tabindex="-1">${s.title}</h2>${step === 1 ? '<p class="ks-hint">Anlamadığınız sorunun yanındaki <b>?</b> işaretine dokunun.</p>' : ''}<div class="ks-fields">${visible(s).map(fieldHTML).join('')}</div>`;
    const foot = step === 0 ? '' : `<div class="ks-foot">${step > 1 || fresh ? '<button type="button" class="ks-back" data-go="back">Geri</button>' : ''}<button type="button" class="ks-main" data-go="${step === LAST ? 'finish' : 'next'}">${step === LAST ? 'Kurulumu bitir' : 'Devam'}</button></div>`;
    el.innerHTML = `${top}<div class="ks-body">${notice ? `<p class="ks-notice">${esc(notice)}</p>` : ''}${body}<p id="ks-error" class="ks-error" role="alert"></p></div>${foot}`;
    const bar = el.querySelector('[data-w]');
    if (bar) bar.style.width = bar.dataset.w + '%';
    if (focus) { el.scrollTop = 0; el.querySelector('h2')?.focus({ preventScroll: true }); }
  }

  function go(where) {
    notice = '';
    if (where === 'new') step = 1;
    else if (where === 'drive') { Drive.connect(); return; }
    else if (where === 'file') { openRestorePicker(); return; }
    else if (where === 'skip') { close(); window.Drive?.sync(); return; }
    else if (where === 'exit') { if (!fresh) { close(); return; } step = 0; }
    else if (where === 'back') step -= 1;
    else if (where === 'finish') { finish(); return; }
    else if (where === 'next') {
      const bad = problem(STEPS[step - 1]);
      if (bad) {
        document.getElementById('ks-error').textContent = bad[1];
        document.getElementById('ks-' + bad[0])?.focus();
        return;
      }
      step += 1;
    }
    render();
  }

  // Sihirbaz açıkken arkadaki sayfaya klavyeyle geçilmesin
  const background = off => document.querySelectorAll('#app-shell > header, #main-content, #app-shell > footer, #main-nav').forEach(x => { x.inert = off; });

  function open() {
    fresh = untouched();
    step = fresh ? 0 : 1;
    help = new Set();
    notice = '';
    readCurrent();
    isOpen = true;
    document.documentElement.classList.add('kurulum');
    root().hidden = false;
    background(true);
    render();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    setDone();
    document.documentElement.classList.remove('kurulum');
    root().hidden = true;
    background(false);
    root().innerHTML = '';
  }

  function init() {
    const el = root();
    el.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.go) go(b.dataset.go);
      else if (b.dataset.step) { step = Number(b.dataset.step); render(); }
      else if (b.dataset.help) {
        const k = b.dataset.help;
        help.has(k) ? help.delete(k) : help.add(k);
        b.setAttribute('aria-expanded', help.has(k));
        document.getElementById(`ks-${k}-yardim`).hidden = !help.has(k);
      } else if (b.dataset.set) {
        const { set, val } = b.dataset;
        d[set] = val;
        render(false);
        el.querySelector(`[data-set="${set}"][aria-pressed="true"]`)?.focus({ preventScroll: true });
      }
    });
    el.addEventListener('input', e => { const k = e.target.dataset?.field; if (k) { d[k] = e.target.value; document.getElementById('ks-error').textContent = ''; } });
    el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); go('next'); } });
    if (!done() && untouched()) open();
  }

  return {
    init, open, close, untouched,
    isOpen: () => isOpen,
    // İlk kurulum sürerken örnek veriler Drive'a gönderilmez
    waiting: () => isOpen && fresh,
    driveEmpty() {
      if (step !== 0) return;
      step = 1;
      notice = 'Google Drive bağlandı, orada kayıtlı veri bulunamadı. Kurulumu bitirince bilgileriniz Drive\'ınıza kaydedilecek.';
      render();
    }
  };
})();
