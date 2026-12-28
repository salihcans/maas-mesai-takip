/*
 * Maaş & Mesai Takip — Copyright (c) 2026 salihcans
 * https://github.com/salihcans/maas-mesai-takip
 * PolyForm Noncommercial 1.0.0: kaynak gösterilerek ticari olmayan kullanım serbesttir, ticari kullanım izne tabidir.
 */
/**
 * GOOGLE DRIVE EŞİTLEME
 * - İzin: drive.file (yalnızca bu uygulamanın oluşturduğu dosya görülebilir)
 * - Sunucu yok: tarayıcı doğrudan kullanıcının kendi Drive'ı ile konuşur
 * - Erişim anahtarı yalnızca bellekte tutulur, diske yazılmaz; sayfa kapanınca silinir
 */
(() => {
  const CLIENT_ID = (window.APP_CONFIG?.GOOGLE_CLIENT_ID || '').trim();
  if (!CLIENT_ID) return; // Drive kapalı

  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const FILE_NAME = 'Maas_Mesai_Verileri.json';
  const API = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const FOLDER_NAME = 'Maas Mesai Yedekleri';
  // En fazla: 7 günlük + 6 aylık + 5 silme öncesi yedek
  const KEEP = { gunluk: 7, aylik: 6, silme: 5 };
  const FIELDS = 'id,name,headRevisionId,modifiedTime,trashed';
  const META_KEY = STORAGE_KEY + '_drive';

  // linked: kullanıcı bağladı mı, fileId/rev: son eşitlenen dosya sürümü, dirty: gönderilmemiş değişiklik var mı
  let meta = readMeta();
  let token = null;
  let tokenExp = 0;
  let tokenClient = null;
  let gsiPromise = null;
  let syncing = false;
  let again = false;
  let timer = null;
  let error = '';
  let waiting = false; // çakışma/onay penceresi açık
  let backups = null;  // Drive yedek listesi (istenince yüklenir)

  class AuthError extends Error {}

  function readMeta() {
    const def = { linked: false, fileId: null, rev: null, dirty: false, lastSync: null, size: null, backupDay: null };
    try { return { ...def, ...JSON.parse(localStorage.getItem(META_KEY) || '{}') }; } catch (e) { return def; }
  }
  function writeMeta() { try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (e) {} }
  const hasToken = () => !!token && Date.now() < tokenExp;

  // ---------------- Oturum ----------------
  function loadGsi() {
    if (window.google?.accounts?.oauth2) return Promise.resolve(initClient());
    if (!gsiPromise) {
      gsiPromise = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = () => { initClient(); res(); };
        s.onerror = () => { gsiPromise = null; s.remove(); rej(new Error('Google\'a ulaşılamadı')); };
        document.head.appendChild(s);
      });
    }
    return gsiPromise;
  }

  function initClient() {
    if (tokenClient) return;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: resp => {
        if (resp.error) return fail('Google izni alınamadı');
        if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) return fail('Drive izni işaretlenmedi. Tekrar bağlanıp kutucuğu işaretleyin.');
        token = resp.access_token;
        tokenExp = Date.now() + (Number(resp.expires_in) - 60) * 1000;
        meta.linked = true;
        error = '';
        writeMeta();
        refresh();
        sync();
      },
      error_callback: err => fail(err?.type === 'popup_failed_to_open'
        ? 'Google penceresi açılamadı. Açılır pencerelere izin verin.' : 'Google girişi tamamlanmadı')
    });
  }

  function fail(msg) { error = msg; refresh(); showToast(msg); }

  // İlk bağlantı: önce ne olacağını anlat, Google kodunu ancak bundan sonra yükle
  function connect() {
    loadGsi().catch(e => fail(e.message));
    openConfirmModal('Google Drive\'a Bağlan',
      `Verileriniz kendi Drive'ınızda "${FILE_NAME}" adlı dosyada saklanacak. Uygulama Drive'ınızdaki diğer dosyaları göremez. Dosya şifrelenmez; Drive'ınıza erişebilen herkes okuyabilir.`,
      requestToken, 'Devam Et', false);
  }

  // Açılır pencere engellenmesin diye doğrudan dokunma anında çağrılır
  function requestToken() {
    if (!tokenClient) {
      loadGsi().then(() => showToast('Hazır, tekrar dokunun')).catch(e => fail(e.message));
      return;
    }
    tokenClient.requestAccessToken({ prompt: '' });
  }

  function disconnect() {
    openConfirmModal('Bağlantıyı Kes', 'Bu cihaz artık Drive ile eşitlenmeyecek. Bu cihazdaki kayıtlar ve Drive\'daki dosya silinmez.', () => {
      clearTimeout(timer);
      token = null;
      backups = null;
      meta = { linked: false, fileId: null, rev: null, dirty: false, lastSync: null, size: null, backupDay: null };
      error = '';
      writeMeta();
      refresh();
      showToast('Drive bağlantısı kesildi');
    }, 'Bağlantıyı Kes');
  }

  // ---------------- Drive istekleri ----------------
  async function call(url, opts = {}) {
    if (!hasToken()) throw new AuthError();
    let res;
    try {
      res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
    } catch (e) { throw new Error('İnternet bağlantısı yok'); }
    if (res.status === 401) { token = null; throw new AuthError(); }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Drive hatası (${res.status})`);
    return res;
  }

  async function findFile() {
    if (meta.fileId) {
      const r = await call(`${API}/${encodeURIComponent(meta.fileId)}?fields=${FIELDS}`);
      const f = r && await r.json();
      if (f && !f.trashed) return f;
    }
    const q = encodeURIComponent("appProperties has { key='app' and value='maas-mesai-takip' } and trashed=false");
    const r = await call(`${API}?q=${q}&orderBy=modifiedTime desc&pageSize=1&fields=files(${FIELDS})`);
    return (r && (await r.json()).files?.[0]) || null;
  }

  async function upload(json, fileId) {
    let r;
    if (fileId) {
      r = await call(`${UPLOAD}/${encodeURIComponent(fileId)}?uploadType=media&fields=${FIELDS}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: json
      });
    } else {
      const b = 'mmt' + Math.random().toString(36).slice(2);
      const info = { name: FILE_NAME, mimeType: 'application/json', appProperties: { app: 'maas-mesai-takip' } };
      const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(info)}\r\n--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${json}\r\n--${b}--`;
      r = await call(`${UPLOAD}?uploadType=multipart&fields=${FIELDS}`, {
        method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body
      });
    }
    if (!r) throw new Error('Drive dosyası bulunamadı');
    return r.json();
  }

  // ---------------- Drive yedekleri ----------------
  const prop = v => encodeURIComponent(`appProperties has { key='app' and value='${v}' } and trashed=false`);

  async function listBackups() {
    const r = await call(`${API}?q=${prop('maas-mesai-takip-yedek')}&orderBy=createdTime desc&pageSize=100&fields=files(id,createdTime,appProperties)`);
    return ((r && (await r.json()).files) || []).filter(f => f.appProperties?.app === 'maas-mesai-takip-yedek');
  }

  async function backupFolder() {
    const r = await call(`${API}?q=${prop('maas-mesai-takip-klasor')}&pageSize=1&fields=files(id)`);
    const f = r && (await r.json()).files?.[0];
    if (f) return f.id;
    const c = await call(`${API}?fields=id`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', appProperties: { app: 'maas-mesai-takip-klasor' } })
    });
    return (await c.json()).id;
  }

  // Drive'daki mevcut dosyayı, üzerine yazılmadan önce Drive içinde kopyalar
  async function backupRemote(fileId, kind, day) {
    const parent = await backupFolder();
    const c = await call(`${API}/${encodeURIComponent(fileId)}/copy?fields=id`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `Yedek_${day}_${kind}.json`, parents: [parent], appProperties: { app: 'maas-mesai-takip-yedek', kind } })
    });
    if (!c) throw new Error('Drive yedeği alınamadı');
    backups = null;
  }

  // Saklanacakları seçer, yalnızca bu uygulamanın eski yedeklerini siler
  async function pruneBackups() {
    const list = await listBackups();
    const keep = new Set();
    const daily = list.filter(f => f.appProperties.kind !== 'silme');
    list.filter(f => f.appProperties.kind === 'silme').slice(0, KEEP.silme).forEach(f => keep.add(f.id));
    daily.slice(0, KEEP.gunluk).forEach(f => keep.add(f.id));
    const months = new Set();
    daily.forEach(f => {
      const m = f.createdTime.slice(0, 7);
      if (!months.has(m) && months.size < KEEP.aylik) { months.add(m); keep.add(f.id); }
    });
    for (const f of list) if (!keep.has(f.id)) await call(`${API}/${encodeURIComponent(f.id)}`, { method: 'DELETE' });
  }

  async function backupBeforePush(fileId) {
    const day = toISO(new Date());
    const loss = !!meta.size && isMassLoss(meta.size, dataSize(getData()));
    if (!loss && meta.backupDay === day) return;
    try {
      await backupRemote(fileId, loss ? 'silme' : 'gunluk', day);
    } catch (e) {
      if (e instanceof AuthError) throw e;
      if (loss) throw new Error('Yedek alınamadığı için silme işlemi Drive\'a gönderilmedi');
      return; // günlük yedek alınamazsa eşitleme durmasın, sonraki gönderimde yeniden denenir
    }
    if (!loss) meta.backupDay = day;
    writeMeta();
    try { await pruneBackups(); } catch (e) { if (e instanceof AuthError) throw e; }
  }

  async function showBackups() {
    if (!hasToken()) { requestToken(); return; }
    try { backups = await listBackups(); } catch (e) { showToast(e.message || 'Yeniden bağlanın'); }
    refresh();
  }

  async function restoreBackup(i) {
    const f = backups?.[i];
    if (!f) return;
    try {
      const r = await call(`${API}/${encodeURIComponent(f.id)}?alt=media`);
      if (!r) throw new Error('Yedek bulunamadı');
      confirmRestore(JSON.parse(await r.text()), f.createdTime);
    } catch (e) { showToast(e instanceof SyntaxError ? 'Bu yedek okunamadı' : e.message || 'Drive\'a yeniden bağlanın'); refresh(); }
  }

  function renderBackups() {
    return `<h3 class="text-[11px] font-bold text-slate-700 mb-1">Google Drive'da</h3>` + (backups === null
      ? `<button data-click="Drive.showBackups()" class="w-full py-2 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold">${hasToken() ? 'Drive Yedeklerini Göster' : 'Bağlan ve Göster'}</button>`
      : backups.length ? backups.map((f, i) => backupRow(f.appProperties.kind, f.createdTime, null, `Drive.restoreBackup(${i})`)).join('') : '<p class="text-[11px] text-slate-400">Henüz yedek yok. İlk yedek, Drive dosyası değişince alınır.</p>');
  }

  const localJSON = () => JSON.stringify(getData());

  function markSynced(file, sentJSON) {
    meta.fileId = file.id;
    meta.rev = file.headRevisionId;
    meta.dirty = localJSON() !== sentJSON; // gönderim sırasında yeni değişiklik olduysa kaybolmasın
    meta.lastSync = Date.now();
    meta.size = dataSize(JSON.parse(sentJSON));
    writeMeta();
    if (meta.dirty) again = true;
  }

  async function push(fileId) {
    if (fileId) await backupBeforePush(fileId);
    const json = localJSON();
    markSynced(await upload(json, fileId), json);
  }

  function applyRemote(file, remote) {
    replaceData(remote);
    markSynced(file, localJSON());
  }

  // ---------------- Eşitleme ----------------
  async function sync(manual = false) {
    if (!meta.linked || waiting) return;
    if (!hasToken()) { refresh(); return; }
    if (syncing) { again = true; return; }
    syncing = true; error = ''; refresh();
    try {
      const wasLinkedTo = meta.fileId;
      const file = await findFile();

      if (!file) {
        if (wasLinkedTo) {
          ask('Drive Dosyası Bulunamadı', 'Dosya silinmiş veya farklı bir Google hesabıyla girilmiş olabilir. Bu cihazdaki verilerle bu hesapta yeni dosya oluşturulsun mu?',
            () => run(() => push(null)), 'Oluştur');
        } else if (window.Setup?.waiting()) { Setup.driveEmpty(); return; }
        else await push(null);
      } else if (file.id === meta.fileId && file.headRevisionId === meta.rev) {
        if (meta.dirty) await push(file.id);
        else { meta.lastSync = Date.now(); writeMeta(); }
      } else {
        // Drive'daki sürüm bu cihazın bildiğinden farklı
        const r = await call(`${API}/${encodeURIComponent(file.id)}?alt=media`);
        let remote = null;
        try { remote = JSON.parse(await r.text()); normalizeState(remote); }
        catch (e) {
          if (Number(remote?.schema) > SCHEMA_VERSION) throw new Error('Drive verisi daha yeni bir sürüme ait. Sayfayı yenileyin.');
          ask('Drive Dosyası Okunamadı', 'Drive\'daki dosya bozulmuş görünüyor. Bu cihazdaki verilerle değiştirilsin mi? Eski hali Drive\'da dosyanın sürüm geçmişinden bulunabilir.',
            () => run(() => push(file.id)), 'Değiştir');
          return;
        }
        const untouched = JSON.stringify(strip(getData())) === JSON.stringify(strip(getDefaultState(Number(Object.keys(state.users[0].years)[0]))));
        const firstTime = file.id !== meta.fileId;
        const localChanged = firstTime ? !untouched : meta.dirty;
        const same = JSON.stringify(strip(remote)) === JSON.stringify(strip(getData()));
        if (same) markSynced(file, localJSON());
        else if (!localChanged) { applyRemote(file, remote); showToast('Drive\'daki güncel veriler alındı'); }
        else showConflict(file, remote);
      }
      if (manual && !waiting) showToast('Drive ile eşitlendi');
    } catch (e) {
      if (!(e instanceof AuthError)) { error = e.message; if (manual) showToast(e.message); }
    } finally {
      syncing = false;
      refresh();
      if (again && hasToken()) { again = false; schedule(500); }
    }
  }

  function strip(d) { const { settings, users, overtimes, extras, absences, leaves } = normalizeState(d); return { settings, users, overtimes, extras, absences, leaves }; }

  // Pencereden seçim yapıldıktan sonraki işlem
  async function run(fn) {
    waiting = false;
    if (syncing) return;
    syncing = true; error = ''; refresh();
    try { await fn(); showToast('Drive ile eşitlendi'); }
    catch (e) { error = e instanceof AuthError ? '' : e.message; }
    finally { syncing = false; refresh(); }
  }

  function modal(html) {
    const m = document.getElementById('conflict-modal');
    document.getElementById('conflict-body').innerHTML = html;
    m.classList.toggle('hidden', !html);
    m.classList.toggle('flex', !!html);
    waiting = !!html;
  }
  let choices = {};
  function choose(k) { const fn = choices[k]; modal(''); if (fn) fn(); refresh(); }

  function ask(title, msg, onOk, okLabel) {
    choices = { ok: onOk, later: () => { error = 'Eşitleme bekliyor'; } };
    modal(`
      <h3 class="text-base font-bold text-slate-900">${esc(title)}</h3>
      <p class="text-xs text-slate-600 leading-relaxed">${esc(msg)}</p>
      <div class="flex gap-2 justify-end">
        <button data-click="Drive.choose('later')" class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">Şimdi Değil</button>
        <button data-click="Drive.choose('ok')" class="px-4 py-2 rounded-xl bg-primary text-white text-xs font-semibold">${esc(okLabel)}</button>
      </div>`);
  }

  function showConflict(file, remote) {
    const count = d => `${d.users?.length || 0} personel, ${d.overtimes?.length || 0} mesai, ${d.extras?.length || 0} ek ödeme/kesinti, ${d.leaves?.length || 0} izin`;
    choices = {
      // Seçilmeyen taraf da kaybolmasın: cihazdaki "önceki veri"de, Drive'daki sürüm geçmişinde ve cihazda kalır
      drive: () => { applyRemote(file, remote); showToast('Drive\'daki veriler alındı'); },
      local: () => {
        try { localStorage.setItem(PREV_KEY, JSON.stringify(remote)); } catch (e) {}
        run(() => push(file.id));
      },
      later: () => { error = 'Hangi verinin kalacağı seçilmedi'; }
    };
    modal(`
      <h3 class="text-base font-bold text-slate-900">Hangi veriler kalsın?</h3>
      <p class="text-xs text-slate-600 leading-relaxed">Hem bu cihazda hem Drive'da farklı kayıtlar var. Seçmediğiniz taraf Ayarlar'daki "önceki veriye dön" düğmesiyle geri alınabilir.</p>
      <button data-click="Drive.choose('drive')" class="w-full text-left p-3 rounded-xl border border-slate-200">
        <span class="block text-xs font-extrabold text-primary">Drive'daki veriler</span>
        <span class="block text-[10.5px] text-slate-500">${esc(new Date(file.modifiedTime).toLocaleString('tr-TR'))} • ${count(remote)}</span>
      </button>
      <button data-click="Drive.choose('local')" class="w-full text-left p-3 rounded-xl border border-slate-200">
        <span class="block text-xs font-extrabold text-primary">Bu cihazdaki veriler</span>
        <span class="block text-[10.5px] text-slate-500">${count(getData())}</span>
      </button>
      <button data-click="Drive.choose('later')" class="w-full py-2 text-xs font-semibold text-slate-500">Şimdi Değil</button>`);
  }

  function schedule(ms = 2000) { clearTimeout(timer); timer = setTimeout(() => sync(), ms); }

  // ---------------- Ekran ----------------
  function status() {
    if (syncing) return { text: 'Eşitleniyor…', cls: 'text-slate-500' };
    if (error) return { text: error, cls: 'text-red-600', act: true };
    if (!hasToken()) return { text: meta.dirty ? 'Gönderilmemiş değişiklik var' : 'Eşitlemek için bağlanın', cls: 'text-amber-700', act: true };
    if (meta.dirty) return { text: 'Değişiklikler gönderilecek', cls: 'text-slate-500' };
    return { text: 'Eşitlendi' + (meta.lastSync ? ' • ' + new Date(meta.lastSync).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : ''), cls: 'text-emerald-700' };
  }

  function actionBtn(cls) {
    return hasToken()
      ? `<button data-click="Drive.sync(true)" class="${cls}">Eşitle</button>`
      : `<button data-click="Drive.requestToken()" class="${cls}">Google Drive'a Bağlan</button>`;
  }

  function renderBanner() {
    const el = document.getElementById('drive-banner');
    const st = status();
    const show = meta.linked && st.act;
    el.className = show ? 'bg-amber-50 border-b border-amber-100 px-4 py-2 flex items-center justify-between gap-2 text-[11px]' : 'hidden';
    el.innerHTML = show ? `<span class="text-amber-900 font-semibold">☁ ${esc(st.text)}</span>${actionBtn('px-3 py-1.5 rounded-lg bg-primary text-white font-bold shrink-0')}` : '';
  }

  function cardInner() {
    if (!meta.linked) return `
      <h2 class="text-xs font-extrabold text-primary">GOOGLE DRIVE</h2>
      <p class="text-[11px] text-slate-600 leading-relaxed">Verilerinizi kendi Google Drive'ınızda saklayın ve başka cihazlardan da kullanın. İsteğe bağlıdır; bağlanmazsanız kayıtlar yalnızca bu cihazda kalır.</p>
      ${error ? `<p class="text-[11px] text-red-600 font-semibold">${esc(error)}</p>` : ''}
      <button data-click="Drive.connect()" class="w-full py-2.5 rounded-xl bg-primary text-white text-xs font-bold">Google Drive'a Bağlan</button>`;
    const st = status();
    return `
      <h2 class="text-xs font-extrabold text-primary">GOOGLE DRIVE</h2>
      <p class="text-[11px] font-semibold ${st.cls}">${esc(st.text)}</p>
      <div class="grid grid-cols-2 gap-2">
        ${actionBtn('py-2.5 rounded-xl bg-primary text-white text-[11px] font-bold')}
        <button data-click="Drive.disconnect()" class="py-2.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold">Bağlantıyı Kes</button>
      </div>
      <p class="text-[10px] text-slate-500">Dosya: ${FILE_NAME}. Google güvenliği gereği sayfa her açıldığında ve yaklaşık saatte bir yeniden bağlanmak gerekir.</p>`;
  }
  const renderCard = () => `<div id="drive-card" class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 space-y-2.5">${cardInner()}</div>`;

  function refresh() {
    renderBanner();
    const c = document.getElementById('drive-card');
    if (c) c.innerHTML = cardInner();
    const b = document.getElementById('drive-backups');
    if (b) b.innerHTML = renderBackups();
  }

  function init() {
    refresh();
    if (meta.linked) loadGsi().catch(() => {});
    // Uygulamaya geri dönünce diğer cihazdaki değişiklikleri al, giderken bekleyeni gönder
    document.addEventListener('visibilitychange', () => {
      if (!meta.linked) return;
      if (document.hidden) { if (meta.dirty && hasToken()) { clearTimeout(timer); sync(); } }
      else { refresh(); if (hasToken()) sync(); }
    });
    window.addEventListener('storage', e => { if (e.key === META_KEY) { meta = readMeta(); refresh(); } });
    window.addEventListener('online', () => { if (hasToken()) sync(); });
  }

  window.Drive = {
    init, connect, requestToken, disconnect, sync, choose, renderCard, showBackups, restoreBackup, renderBackups, renderBanner,
    isLinked: () => meta.linked,
    reloadMeta: () => { meta = readMeta(); },
    onLocalChange: () => {
      if (!meta.linked) return;
      meta.dirty = true;
      writeMeta();
      refresh();
      if (hasToken()) schedule();
    }
  };
})();
