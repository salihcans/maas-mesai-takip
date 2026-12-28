/*
 * Maaş & Mesai Takip — Copyright (c) 2026 salihcans
 * https://github.com/salihcans/maas-mesai-takip
 * PolyForm Noncommercial 1.0.0: kaynak gösterilerek ticari olmayan kullanım serbesttir, ticari kullanım izne tabidir.
 */
/**
 * ============================================================================
 * MAAŞ & MESAİ TAKİP: BORDRO, MESAİ, EK ÖDEME VE İZİN MOTORU
 * ============================================================================
 */

// Uygulama başka bir sitenin içine gömülüp kullanıcı kandırılamasın
if (window.top !== window.self) {
  document.documentElement.textContent = '';
  throw new Error('Bu uygulama başka bir sayfanın içinde açılamaz');
}

const SCHEMA_VERSION = 3;
const STORAGE_KEY = 'maas_mesai_pro_2027_public_v1'; // eski kayıtlar kaybolmasın diye adı değiştirilmedi
const PREV_KEY = STORAGE_KEY + '_onceki';   // son geri yükleme / sıfırlama öncesi kopya

const MONTHS_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
];

const DAYS_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

const WEEK_HOLIDAY_OPTIONS = [
  'Cumartesi / Pazar', 'Pazar', 'Cumartesi', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma'
];

const EXTRA_CATEGORIES = [
  'Yol Yardımı', 'Yemek Yardımı', 'Prim / İkramiye', 'Vardiya / Gece Primi',
  'Bayram / Yakacak Yardımı', 'Avans', 'İcra / Nafaka', 'Sendika / Aidat', 'Diğer'
];

const OT_TYPES = ['Otomatik', 'Hafta İçi', 'Hafta Tatili', 'Resmi Tatil', 'Bayram Tatili', 'Gece / Özel'];
const LEAVE_TYPES = ['Yıllık İzin', 'Mazeret İzni', 'Sağlık Raporu', 'Ücretsiz İzin', 'Doğum/Babalık İzni'];
const LEAVE_STATUSES = ['Kullanıldı', 'Onaylandı', 'Planlandı'];

// Katsayı = maaşa EK olarak ödenecek saat ücreti çarpanı.
// Aylık ücret tatil gününün ücretini zaten içerdiği için resmi/dini bayramda yasal ek ödeme 1 günlük ücrettir.
const LEGAL_MULTIPLIERS = { weekday: 1.5, weekend: 1.5, holiday: 1, religious: 1, night: 1.25 };

const ABSENCE_TYPES = [
  'Ücretsiz İzin', 'Devamsızlık', 'Saatlik Eksik Çalışma', 'Rapor Kesintisi'
];

// ============================================================================
// YILLAR: yasal değerler ve resmi tatiller (veriler yillar.js dosyasında)
// ============================================================================
const pad2 = n => String(n).padStart(2, '0');
const toISO = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const LEGAL_YEARS = Object.keys(window.YEAR_PARAMS).map(Number).sort((a, b) => a - b);

// O yılın yasal değerleri. Bilinmeyen yılda en yakın bilinen yıl kullanılır (from: hangi yıldan alındığı).
function legalParams(year) {
  const known = LEGAL_YEARS.filter(y => y <= year).pop() ?? LEGAL_YEARS[0];
  const p = window.YEAR_PARAMS[known];
  return { ...p, brackets: [...p.brackets], from: known, estimated: known !== year || !!p.tahmini };
}

const holidayCache = {};
// Yılın tatilleri: { 'YYYY-AA-GG': { name, val (arife 0.5), kind: 'resmi' | 'dini' | 'ikisi' } }
function holidaysOf(year) {
  if (holidayCache[year]) return holidayCache[year];
  const list = {};
  const add = (iso, name, val, kind) => {
    const e = list[iso];
    list[iso] = e ? { name: `${e.name} & ${name}`, val: Math.max(e.val, val), kind: e.kind === kind ? kind : 'ikisi' } : { name, val, kind };
  };
  const rel = window.RELIGIOUS_HOLIDAYS[year];
  if (rel) [['Ramazan Bayramı', rel.ramazan, 3], ['Kurban Bayramı', rel.kurban, 4]].forEach(([name, first, days]) => {
    const [m, d] = first.split('-').map(Number);
    add(toISO(new Date(year, m - 1, d - 1)), `${name} Arifesi`, 0.5, 'dini');
    for (let i = 0; i < days; i++) add(toISO(new Date(year, m - 1, d + i)), `${name} ${i + 1}. Gün`, 1, 'dini');
  });
  [['01-01', 'Yılbaşı', 1], ['04-23', 'Ulusal Egemenlik ve Çocuk Bayramı', 1], ['05-01', 'Emek ve Dayanışma Günü', 1],
    ['05-19', 'Gençlik ve Spor Bayramı', 1], ['07-15', 'Demokrasi ve Millî Birlik Günü', 1], ['08-30', 'Zafer Bayramı', 1],
    ['10-28', 'Cumhuriyet Bayramı Arifesi', 0.5], ['10-29', 'Cumhuriyet Bayramı', 1]
  ].forEach(([md, name, val]) => add(`${year}-${md}`, name, val, 'resmi'));
  return (holidayCache[year] = list);
}
function holidayOn(iso) { return holidaysOf(Number(iso.slice(0, 4)))[iso] || null; }

const yearOf = iso => Number(String(iso).slice(0, 4));
const curYear = () => state.activeYear;

// Seçilebilen yıllar: bilinen yıllar + bu yıl + kaydı olan yıllar
function yearList() {
  const set = new Set([...LEGAL_YEARS, ...Object.keys(window.RELIGIOUS_HOLIDAYS).map(Number), new Date().getFullYear(), state.activeYear]);
  state.users.forEach(u => Object.keys(u.years).forEach(y => set.add(Number(y))));
  [...state.overtimes, ...state.extras, ...state.absences].forEach(x => set.add(yearOf(x.date)));
  state.leaves.forEach(l => set.add(yearOf(l.start)));
  return [...set].sort((a, b) => a - b);
}

function createEmptyOverrides() {
  return Array.from({ length: 12 }, () => ({
    baseOverride: null,
    hoursOverride: null,
    primInput: 0
  }));
}

const TERM_DEFAULTS = {
  workType: 'Aylık Maaş',          // 'Aylık Maaş' | 'Saatlik Ücret'
  agreementType: 'Net',            // 'Net' | 'Brüt'
  baseWage: 0,
  normalHoursMode: 'Sabit (225)',  // 'Sabit (225)' | 'Takvim Günü (28/30/31)'
  otMethod: 'Direkt Net',          // 'Direkt Net' | 'Yasal Bordro'
  status: 'Normal',                // 'Normal' | 'Emekli'
  weekHoliday: 'Cumartesi / Pazar',
  bes: false,
  annualLeave: 14,
  carriedLeave: null               // null: önceki yıldan kalan izin otomatik devreder
};

// Yıldan yıla değişebilen ayarlar. Bir yılda değiştirilen ayar sonraki yıllara geçer, önceki yılları etkilemez.
const SETTING_DEFAULTS = {
  multipliers: { ...LEGAL_MULTIPLIERS },
  holidayFullDay: true,            // tatilde 1 saat bile çalışılsa tam gün; günlük süreyi aşan kısım fazla mesai
  fixedMonthlyHours: 225,
  dailyHours: 7.5,
  besRate: 0.03,
  stampTaxRate: 0.00759,
  annualOTLimit: 270,
  excludeWeekHolidayInLeave: true,
  unpaidIncludesWeekHoliday: false
};
const LEGAL_KEYS = ['minWageGross', 'brackets']; // yalnızca değiştirildiği yıl için geçerli

function getDefaultState(year = new Date().getFullYear()) {
  const user = (id, name, terms) => ({ id, name, dept: 'Genel', years: { [year]: { ...TERM_DEFAULTS, ...terms, monthOverrides: createEmptyOverrides() } } });
  return {
    schema: SCHEMA_VERSION,
    activeYear: year,
    activeUserId: 'p1',
    activeTab: 'dashboard',
    otFilterAll: false,
    hideAmounts: false,
    extrasSubTab: 'allowances', // 'allowances' | 'absences'
    settings: {},               // { '2027': { yalnızca değiştirilen ayarlar } }
    users: [
      user('p1', 'Personel 1', { baseWage: 75000 }),
      user('p2', 'Personel 2', { workType: 'Saatlik Ücret', baseWage: 350, normalHoursMode: 'Takvim Günü (28/30/31)', weekHoliday: 'Pazar' })
    ],
    overtimes: [],
    extras: [],
    absences: [],
    leaves: []
  };
}

// Bir yılın geçerli ayarları
function settingsOf(year = curYear()) {
  const legal = legalParams(year);
  const own = state.settings[year] || {};
  const out = { ...SETTING_DEFAULTS, multipliers: { ...LEGAL_MULTIPLIERS } };
  Object.keys(state.settings).map(Number).filter(y => y <= year).sort((a, b) => a - b).forEach(y => {
    Object.entries(state.settings[y]).forEach(([k, v]) => { if (!LEGAL_KEYS.includes(k)) out[k] = k === 'multipliers' ? { ...v } : v; });
  });
  return {
    ...out,
    minWageGross: own.minWageGross ?? legal.minWageGross,
    brackets: [...(own.brackets || legal.brackets)],
    sgkCeiling: legal.sgkCeiling,
    legalCustom: LEGAL_KEYS.some(k => own[k] !== undefined),
    legal
  };
}
function setSetting(key, val) { (state.settings[curYear()] ||= {})[key] = val; }

// Personelin o yılki çalışma koşulları. O yıla ait kayıt yoksa önceki yılın son hali devralınır.
function termsOf(user, year) {
  const own = user.years[year];
  const stored = Object.keys(user.years).map(Number).sort((a, b) => a - b);
  const prevYear = stored.filter(y => y < year).pop();
  let t;
  if (own) t = { ...own };
  else if (prevYear !== undefined) {
    const p = user.years[prevYear];
    // Yıl içinde zam yapıldıysa Aralık ücreti yeni yılın bazı olur
    t = { ...p, baseWage: p.monthOverrides[11].baseOverride ?? p.baseWage, carriedLeave: null, monthOverrides: createEmptyOverrides() };
  } else t = { ...user.years[stored[0]], carriedLeave: null, monthOverrides: createEmptyOverrides() };
  t.carriedAuto = t.carriedLeave === null;
  if (t.carriedAuto) t.carriedLeave = prevYear === undefined ? 0 : leaveRemaining(user, year - 1);
  return t;
}
function leaveRemaining(user, year) {
  const v = userView(user, year);
  const used = state.leaves.filter(l => l.userId === user.id && l.type === 'Yıllık İzin').reduce((s, l) => s + calcLeaveEntry(l.start, l.returnDate, v, year, l.halfDay !== false).netDays, 0);
  return v.annualLeave + v.carriedLeave - used;
}

// Personel + seçili yılın koşulları (yalnızca okumak için)
function userView(user, year = curYear()) {
  return { id: user.id, name: user.name, dept: user.dept, raw: user, year, inherited: !user.years[year], ...termsOf(user, year) };
}
const userViews = () => state.users.map(u => userView(u));

// Seçili yılın kaydını değiştirmek için: yoksa devralınan değerlerle oluşturur
function editableTerms(user, year = curYear()) {
  if (!user.years[year]) {
    const { carriedAuto, ...t } = termsOf(user, year);
    user.years[year] = { ...t, carriedLeave: carriedAuto ? null : t.carriedLeave };
  }
  return user.years[year];
}

let state = loadState();
let lastDataJSON = JSON.stringify(getData());
let openMonthIdx = null;
let editingUserId = null; // null | 'new' | user.id
let confirmCb = null;

// ============================================================================
// VERİ DOĞRULAMA, KAYDETME
// ============================================================================
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toNum(v, def = 0, min = 0, max = 1e9) {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

function toText(v, max = 200) { return typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : ''; }

function pick(v, list, def) { return list.includes(v) ? v : def; }

function isValidISO(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return y >= 2000 && y <= 2100 && dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

// İşe giriş tarihi 2000 öncesi de olabilir
function validHire(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '1950-01-01' || v > '2100-12-31') return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getMonth() === m - 1 && dt.getDate() === d;
}
function inYear(iso, year = curYear()) { return typeof iso === 'string' && iso.startsWith(year + '-'); }

function newId(prefix) { return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// Dışarıdan gelen (yedek, Drive, eski sürüm) veriyi güvenli ve eksiksiz hale getirir. Geçersizse hata fırlatır.
function normalizeState(p) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.users) || !p.users.length) throw new Error('Personel listesi bulunamadı');
  if (Number(p.schema) > SCHEMA_VERSION) throw new Error('Bu veri uygulamanın daha yeni bir sürümüne ait. Sayfayı yenileyin.');
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const validYear = y => /^20\d\d$/.test(y);

  // Verilen ayarları doğrular, yalnızca geçerli olanları döndürür
  const cleanSettings = g => {
    const o = {};
    const num = (k, min, max) => { if (g[k] !== undefined && Number.isFinite(Number(g[k])) && g[k] !== null && g[k] !== '') o[k] = toNum(g[k], 0, min, max); };
    num('minWageGross', 1); num('stampTaxRate', 0, 1); num('fixedMonthlyHours', 1, 744); num('dailyHours', 0.5, 24);
    num('besRate', 0, 1); num('annualOTLimit', 1, 8784);
    ['holidayFullDay', 'excludeWeekHolidayInLeave', 'unpaidIncludesWeekHoliday'].forEach(k => { if (typeof g[k] === 'boolean') o[k] = g[k]; });
    if (Array.isArray(g.brackets) && g.brackets.length === 4) {
      const b = g.brackets.map(x => toNum(x, 0));
      if (b.every((x, i) => x > (i ? b[i - 1] : 0))) o.brackets = b;
    }
    if (isObj(g.multipliers)) {
      const m = g.multipliers, L = LEGAL_MULTIPLIERS;
      o.multipliers = {
        weekday: toNum(m.weekday, L.weekday, 0, 20), weekend: toNum(m.weekend, L.weekend, 0, 20), holiday: toNum(m.holiday, L.holiday, 0, 20),
        religious: toNum(m.religious, toNum(m.holiday, L.religious, 0, 20), 0, 20), night: toNum(m.night, L.night, 0, 20)
      };
    }
    return o;
  };

  const oldSchema = Number(p.schema) || 1;
  const settings = {};
  if (oldSchema < 3) {
    // 1. ve 2. sürüm yalnızca 2027 yılını tutuyordu
    if (isObj(p.general)) {
      const o = cleanSettings(p.general);
      if (oldSchema === 1) {
        if ((o.brackets || []).join() === '230000,480000,1800000,6400000') delete o.brackets;
        if (o.multipliers) o.holidayFullDay = false; // eski yedeğin sonuçları değişmesin
      } else if (p.general.bracketsCustom !== true) delete o.brackets;
      if (o.minWageGross === legalParams(2027).minWageGross) delete o.minWageGross;
      Object.keys(o).forEach(k => { if (JSON.stringify(o[k]) === JSON.stringify(SETTING_DEFAULTS[k])) delete o[k]; });
      if (Object.keys(o).length) settings[2027] = o;
    }
  } else if (isObj(p.settings)) {
    Object.keys(p.settings).filter(validYear).forEach(y => {
      const o = isObj(p.settings[y]) ? cleanSettings(p.settings[y]) : {};
      if (Object.keys(o).length) settings[y] = o;
    });
  }

  const cleanTerms = u => {
    const ovs = Array.isArray(u.monthOverrides) ? u.monthOverrides : [];
    const opt = v => (v === null || v === undefined || v === '' ? null : toNum(v, null));
    return {
      workType: pick(u.workType, ['Aylık Maaş', 'Saatlik Ücret'], TERM_DEFAULTS.workType),
      agreementType: pick(u.agreementType, ['Net', 'Brüt'], TERM_DEFAULTS.agreementType),
      baseWage: toNum(u.baseWage),
      normalHoursMode: pick(u.normalHoursMode, ['Sabit (225)', 'Takvim Günü (28/30/31)'], TERM_DEFAULTS.normalHoursMode),
      otMethod: pick(u.otMethod, ['Direkt Net', 'Yasal Bordro'], TERM_DEFAULTS.otMethod),
      status: pick(u.status, ['Normal', 'Emekli'], TERM_DEFAULTS.status),
      weekHoliday: pick(u.weekHoliday, WEEK_HOLIDAY_OPTIONS, TERM_DEFAULTS.weekHoliday),
      bes: u.bes === true,
      annualLeave: toNum(u.annualLeave, 14, 0, 366),
      carriedLeave: u.carriedLeave === null || u.carriedLeave === undefined || u.carriedLeave === '' || (oldSchema < 3 && !Number(u.carriedLeave)) ? null : toNum(u.carriedLeave, 0, -366, 1000),
      monthOverrides: createEmptyOverrides().map((e, i) => {
        const o = isObj(ovs[i]) ? ovs[i] : e;
        return { baseOverride: opt(o.baseOverride), hoursOverride: opt(o.hoursOverride), primInput: toNum(o.primInput) };
      })
    };
  };

  const idMap = new Map();
  const users = p.users.filter(u => u && typeof u === 'object').map(u => {
    let id = toText(u.id, 60);
    if (!/^[\w-]+$/.test(id) || [...idMap.values()].includes(id)) id = newId('p');
    if (!idMap.has(String(u.id))) idMap.set(String(u.id), id);
    const years = {};
    if (oldSchema < 3) years[2027] = cleanTerms(u);
    else if (isObj(u.years)) Object.keys(u.years).filter(validYear).sort().forEach(y => { if (isObj(u.years[y])) years[y] = cleanTerms(u.years[y]); });
    if (!Object.keys(years).length) years[new Date().getFullYear()] = cleanTerms({});
    return { id, name: toText(u.name, 80).trim() || 'Personel', dept: toText(u.dept, 80).trim() || 'Genel', ...(validHire(u.hireDate) ? { hireDate: u.hireDate } : {}), years };
  });
  if (!users.length) throw new Error('Personel listesi bulunamadı');

  const seen = new Set();
  const records = (list, prefix, mapFn, dateKey = 'date') => (Array.isArray(list) ? list : [])
    .filter(x => x && typeof x === 'object' && isValidISO(x[dateKey]) && idMap.has(String(x.userId)))
    .map(x => {
      let id = toText(x.id, 60);
      if (!/^[\w-]+$/.test(id) || seen.has(id)) id = newId(prefix);
      seen.add(id);
      return { id, userId: idMap.get(String(x.userId)), note: toText(x.note), ...mapFn(x) };
    });

  const OLD_OT = { 'Hafta İçi %50': 'Hafta İçi', 'Hafta Tatili %100': 'Hafta Tatili', 'Resmi Tatil %100': 'Resmi Tatil' };
  return {
    schema: SCHEMA_VERSION,
    activeYear: validYear(String(p.activeYear)) ? Number(p.activeYear) : oldSchema < 3 ? 2027 : new Date().getFullYear(),
    activeUserId: idMap.get(String(p.activeUserId)) || users[0].id,
    activeTab: pick(p.activeTab, ['dashboard', 'stats', 'exit', 'months', 'overtime', 'extras', 'leave', 'settings'], 'dashboard'),
    otFilterAll: p.otFilterAll === true,
    hideAmounts: p.hideAmounts === true,
    extrasSubTab: pick(p.extrasSubTab, ['allowances', 'absences'], 'allowances'),
    settings, users,
    overtimes: records(p.overtimes, 'ot', x => ({
      date: x.date, type: pick(OLD_OT[x.type] || x.type, OT_TYPES, 'Otomatik'),
      hours: toNum(x.hours, 0, 0, 24), minutes: toNum(x.minutes, 0, 0, 59)
    })),
    extras: records(p.extras, 'ex', x => ({
      date: x.date, flow: pick(x.flow, ['Ödeme (+)', 'Kesinti (-)'], 'Ödeme (+)'),
      category: pick(x.category, EXTRA_CATEGORIES, 'Diğer'),
      calcType: pick(x.calcType, ['Net (Ele Geçen)', 'Brüt (Bordro)'], 'Net (Ele Geçen)'), amount: toNum(x.amount)
    })),
    absences: records(p.absences, 'ab', x => ({
      date: x.date, type: pick(x.type, ABSENCE_TYPES, ABSENCE_TYPES[0]),
      days: toNum(x.days, 0, 0, 31), hours: toNum(x.hours, 0, 0, 744), minutes: toNum(x.minutes, 0, 0, 59)
    })),
    leaves: records(p.leaves, 'lv', x => ({
      start: x.start, returnDate: isValidISO(x.returnDate) ? x.returnDate : x.start,
      type: pick(x.type, LEAVE_TYPES, LEAVE_TYPES[0]), status: pick(x.status, LEAVE_STATUSES, 'Planlandı'),
      ...(typeof x.halfDay === 'boolean' ? { halfDay: x.halfDay } : {})
    }), 'start')
  };
}

function loadState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultState();
    const parsed = JSON.parse(raw);
    // Yapı değişmeden önceki halin kopyası
    if ((Number(parsed.schema) || 1) < SCHEMA_VERSION) { try { localStorage.setItem(`${STORAGE_KEY}_v${Number(parsed.schema) || 1}`, raw); } catch (_) {} }
    return normalizeState(parsed);
  } catch (e) {
    // Okunamayan veriyi silmek yerine kenara koy
    try { if (raw) localStorage.setItem(STORAGE_KEY + '_bozuk', raw); } catch (_) {}
    return getDefaultState();
  }
}

// Yedeklenen / Drive'a giden kısım (hangi sekmenin açık olduğu gibi ekran bilgileri hariç)
function getData() {
  const { settings, users, overtimes, extras, absences, leaves } = state;
  return { app: 'maas-mesai-takip', schema: SCHEMA_VERSION, settings, users, overtimes, extras, absences, leaves };
}

function saveState() {
  let ok = true;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) { ok = false; setTimeout(() => showToast('⚠️ Tarayıcı kaydedemedi! JSON yedek alın'), 50); }
  const json = JSON.stringify(getData());
  if (json !== lastDataJSON) {
    keepLocalBackup(lastDataJSON, json);
    lastDataJSON = json;
    if (window.Drive) Drive.onLocalChange();
  }
  return ok;
}

// ---------------- Yedek geçmişi ----------------
// Bu cihazda: günün ilk değişikliğinden önceki hal (son 7 gün) + toplu silmelerden önceki hal (son 5)
const HISTORY_KEY = STORAGE_KEY + '_gecmis';
const HISTORY_LIMIT = { gunluk: 7, silme: 5 };

function dataSize(d) {
  const n = k => (Array.isArray(d[k]) ? d[k].length : 0);
  return { users: n('users'), records: n('overtimes') + n('extras') + n('absences') + n('leaves') };
}
// Çok sayıda kaydın veya bir personelin birden kaybolması
function isMassLoss(before, after) {
  const lost = before.records - after.records;
  return after.users < before.users || (before.records > 0 && after.records === 0) || (lost >= 3 && after.records <= before.records * 0.75);
}
function localBackups() {
  try { const l = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
}
function keepLocalBackup(beforeJSON, afterJSON) {
  try {
    const before = JSON.parse(beforeJSON);
    const size = dataSize(before);
    const loss = isMassLoss(size, dataSize(JSON.parse(afterJSON)));
    const list = localBackups();
    const day = toISO(new Date());
    if (!loss && (size.records === 0 || list.some(b => b.kind === 'gunluk' && b.day === day))) return;
    list.unshift({ id: newId('y'), kind: loss ? 'silme' : 'gunluk', day, at: Date.now(), size, data: before });
    const seen = { gunluk: 0, silme: 0 };
    let keep = list.filter(b => ++seen[b.kind] <= HISTORY_LIMIT[b.kind]);
    // Tarayıcı deposu dolarsa en eskiden başlayarak azalt
    while (keep.length) {
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(keep)); return; } catch (e) { keep = keep.slice(0, -1); }
    }
  } catch (e) {}
}
const BACKUP_LABEL = { gunluk: 'Günlük', silme: 'Silme öncesi' };
function backupRow(kind, at, size, action) {
  return `
    <div class="flex items-center justify-between gap-2 py-1.5 border-t border-slate-100 text-[11px]">
      <div class="min-w-0">
        <span class="font-bold text-slate-800">${esc(new Date(at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }))}</span>
        <span class="ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${kind === 'silme' ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-600'}">${BACKUP_LABEL[kind] || 'Yedek'}</span>
        ${size ? `<span class="block text-[10px] text-slate-500">${size.users} personel, ${size.records} kayıt</span>` : ''}
      </div>
      <button data-click="${action}" class="shrink-0 px-2.5 py-1 rounded-lg bg-primary-soft text-primary text-[10px] font-bold">Geri Yükle</button>
    </div>`;
}
function restoreLocalBackup(id) {
  const b = localBackups().find(x => x.id === id);
  if (b) confirmRestore(b.data, b.at);
}
function confirmRestore(data, at) {
  let size;
  try { size = dataSize(normalizeState(data)); } catch (e) { showToast('Bu yedek okunamadı'); return; }
  openConfirmModal('Yedeğe Dön', `${new Date(at).toLocaleString('tr-TR')} tarihli yedekte ${size.users} personel ve ${size.records} kayıt var. Mevcut verilerin yerine geçecek. Emin misiniz?`, () => {
    replaceData(data);
    showToast('Yedek geri yüklendi');
  }, 'Geri Yükle', false);
}
function renderBackupCard() {
  const list = localBackups();
  return `
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 space-y-2.5">
      <h2 class="text-xs font-extrabold text-primary uppercase">Yedek Geçmişi</h2>
      <p class="text-[10px] text-slate-500 leading-relaxed">Uygulama her gün ilk değişiklikten ve toplu silmelerden önce otomatik yedek alır. Eskiler kendiliğinden silinir.</p>
      <div>
        <h3 class="text-[11px] font-bold text-slate-700 mb-1">Bu cihazda</h3>
        ${list.length ? list.map(b => backupRow(b.kind, b.at, b.size, `restoreLocalBackup('${/^[\w-]+$/.test(b.id) ? b.id : ''}')`)).join('') : '<p class="text-[11px] text-slate-400">Henüz yedek yok.</p>'}
      </div>
      ${window.Drive && Drive.isLinked() ? `<div id="drive-backups">${Drive.renderBackups()}</div>` : ''}
    </div>`;
}

// Tüm veriyi değiştir (geri yükleme, sıfırlama, Drive'dan alma). Önceki hali saklanır.
function replaceData(parsed, { keepPrev = true } = {}) {
  const next = normalizeState(parsed); // geçersizse burada durur, mevcut veri bozulmaz
  if (keepPrev) { try { localStorage.setItem(PREV_KEY, JSON.stringify(getData())); } catch (e) {} }
  next.activeTab = state.activeTab;
  next.hideAmounts = state.hideAmounts;
  next.activeYear = parsed.activeYear ? next.activeYear : (Number(parsed.schema) || 1) < 3 ? 2027 : state.activeYear;
  if (next.users.some(u => u.id === state.activeUserId)) next.activeUserId = state.activeUserId;
  state = next;
  openMonthIdx = null;
  window.Setup?.close(); // yedek veya Drive verisi geldi, kuruluma gerek kalmadı
  saveState();
  renderAll();
}

function hasPrev() { try { return !!localStorage.getItem(PREV_KEY); } catch (e) { return false; } }

function restorePrev() {
  openConfirmModal('Önceki Veriye Dön', 'Son geri yükleme, sıfırlama veya Drive aktarımından önceki kayıtlar geri gelecek. Emin misiniz?', () => {
    try { replaceData(JSON.parse(localStorage.getItem(PREV_KEY))); showToast('Önceki veri geri getirildi'); }
    catch (e) { showToast('Önceki veri okunamadı'); }
  });
}

function defaultDate() {
  const iso = toISO(new Date());
  return inYear(iso) ? iso : `${curYear()}-01-01`;
}
let lastFormDate = null;
function formDate() { return lastFormDate && inYear(lastFormDate) ? lastFormDate : defaultDate(); }

function checkDate(date) {
  if (!isValidISO(date)) { showToast('Lütfen geçerli bir tarih seçin'); return false; }
  // Düzenlenen kayıt önceki yıldan başlıyorsa (yıla yayılan izin) kendi yılı da kabul edilir
  const orig = editedRecord();
  const origYear = orig ? Number((orig.start || orig.date).slice(0, 4)) : null;
  if (!inYear(date) && !(origYear && inYear(date, origYear))) { showToast(`Seçili yıl ${curYear()}. Başka yıla kayıt için üstten yılı değiştirin`); return false; }
  return true;
}

function getActiveUser() {
  let u = state.users.find(x => x.id === state.activeUserId);
  if (!u) { u = state.users[0]; state.activeUserId = u.id; }
  return userView(u);
}

function getUserById(id, year = curYear()) {
  const u = state.users.find(x => x.id === id);
  return u ? userView(u, year) : getActiveUser();
}

function setActiveYear(y) {
  state.activeYear = Number(y);
  editing = null;
  openMonthIdx = null;
  saveState();
  renderAll();
}

function getInitials(name) {
  return (name || 'K').trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toLocaleUpperCase('tr-TR') || '').join('') || 'K';
}

// ============================================================================
// FORMATLAMA & YARDIMCILAR
// ============================================================================
function fmtTRY(n) {
  if (!isFinite(n)) n = 0;
  return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' ₺';
}

function fmtNum(n, dec = 2) {
  if (!isFinite(n)) n = 0;
  return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n);
}

function fmtHHMM(totalMinutes) {
  const mins = Math.round(Math.max(0, totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function fmtDateTR(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function daysInMonth(year, monthIdx) {
  return new Date(year, monthIdx + 1, 0).getDate();
}

function isDayWeekHoliday(dayOfWeek, weekHolidayStr) {
  // dayOfWeek: 0=Pazar, 1=Pazartesi, ..., 6=Cumartesi
  if (weekHolidayStr === 'Cumartesi / Pazar') return dayOfWeek === 6 || dayOfWeek === 0;
  const map = { 'Pazar': 0, 'Pazartesi': 1, 'Salı': 2, 'Çarşamba': 3, 'Perşembe': 4, 'Cuma': 5, 'Cumartesi': 6 };
  return dayOfWeek === (map[weekHolidayStr] ?? 0);
}

function showToast(msg, undo = null) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.toggle('pointer-events-none', !undo);
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'Geri Al';
    b.className = 'ml-3 underline font-extrabold';
    b.onclick = () => { undo(); showToast('Geri alındı'); };
    el.appendChild(b);
  }
  el.classList.remove('opacity-0');
  el.classList.add('opacity-100');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    el.classList.remove('opacity-100');
    el.classList.add('opacity-0', 'pointer-events-none');
  }, undo ? 6000 : 2200);
}

function openConfirmModal(title, msg, onConfirm, okLabel = 'Onayla', danger = true) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-msg').textContent = msg;
  confirmCb = onConfirm;
  const okBtn = document.getElementById('confirm-ok-btn');
  okBtn.textContent = okLabel;
  okBtn.classList.toggle('bg-red-600', danger);
  okBtn.classList.toggle('bg-primary', !danger);
  const m = document.getElementById('confirm-modal');
  m.classList.remove('hidden');
  m.classList.add('flex');
  document.getElementById('confirm-ok-btn').onclick = () => {
    closeConfirmModal();
    if (confirmCb) confirmCb();
  };
}

function closeConfirmModal() {
  const m = document.getElementById('confirm-modal');
  m.classList.add('hidden');
  m.classList.remove('flex');
}

// ============================================================================
// TÜRKİYE BORDRO & VERGİ HESAPLAMA MOTORU
// ============================================================================
function cumTax(matrah, brackets) {
  if (matrah <= 0) return 0;
  const [b1, b2, b3, b4] = brackets;
  let tax = 0;
  let rem = matrah;
  if (rem > b4) { tax += (rem - b4) * 0.40; rem = b4; }
  if (rem > b3) { tax += (rem - b3) * 0.35; rem = b3; }
  if (rem > b2) { tax += (rem - b2) * 0.27; rem = b2; }
  if (rem > b1) { tax += (rem - b1) * 0.20; rem = b1; }
  tax += rem * 0.15;
  return tax;
}

function getTaxRate(cumMatrah, brackets) {
  const [b1, b2, b3, b4] = brackets;
  if (cumMatrah <= b1) return 15;
  if (cumMatrah <= b2) return 20;
  if (cumMatrah <= b3) return 27;
  if (cumMatrah <= b4) return 35;
  return 40;
}

function getExemptions(gen) {
  const minGross = gen.minWageGross;
  const minMonthlyGVMatrah = minGross * 0.85;
  const gvExemptions = [];
  let prev = 0;
  for (let m = 0; m < 12; m++) {
    const curr = prev + minMonthlyGVMatrah;
    gvExemptions.push(cumTax(curr, gen.brackets) - cumTax(prev, gen.brackets));
    prev = curr;
  }
  const dvExemption = minGross * (Number(gen.stampTaxRate) || 0.00759);
  const sgkTavan = minGross * gen.sgkCeiling;
  const netMinWage = minGross * 0.85;
  return { gvExemptions, dvExemption, sgkTavan, netMinWage };
}

function calcPayrollFromGross(gross, prevCumGV, monthIdx, user, gen, ex) {
  gross = Math.max(0, gross);
  const sgkMatrah = Math.min(gross, ex.sgkTavan);
  const isEmekli = user.status === 'Emekli';
  const sgkIsci = isEmekli ? sgkMatrah * 0.075 : sgkMatrah * 0.14;
  const issizlik = isEmekli ? 0 : sgkMatrah * 0.01;
  const gvMatrah = Math.max(0, gross - sgkIsci - issizlik);
  const cumGV = prevCumGV + gvMatrah;

  const hesaplananGV = cumTax(cumGV, gen.brackets) - cumTax(prevCumGV, gen.brackets);
  const gvIstisna = Math.min(hesaplananGV, ex.gvExemptions[monthIdx]);
  const odenecekGV = Math.max(0, hesaplananGV - ex.gvExemptions[monthIdx]);

  const rawDV = gross * gen.stampTaxRate;
  const dvIstisna = Math.min(rawDV, ex.dvExemption);
  const odenecekDV = Math.max(0, rawDV - ex.dvExemption);

  const bes = user.bes ? sgkMatrah * gen.besRate : 0; // prime esas kazanç, SGK tavanıyla sınırlı
  const net = gross - sgkIsci - issizlik - odenecekGV - odenecekDV - bes;
  const taxRate = getTaxRate(cumGV, gen.brackets);

  return {
    gross, sgkMatrah, sgkIsci, issizlik, gvMatrah, cumGV,
    hesaplananGV, gvIstisna, odenecekGV, odenecekDV, dvIstisna, bes, net, taxRate
  };
}

// Exact binary search solver accurate to < 0.0001 TL
function solveGrossForNet(targetNet, prevCumGV, monthIdx, user, gen, ex) {
  if (targetNet <= 0) return 0;
  let lo = targetNet * 0.85;
  let hi = targetNet * 2.8 + 100000;
  while (calcPayrollFromGross(hi, prevCumGV, monthIdx, user, gen, ex).net < targetNet) {
    hi *= 2;
    if (hi > 1e9) break;
  }
  for (let i = 0; i < 70; i++) {
    const mid = (lo + hi) / 2;
    const res = calcPayrollFromGross(mid, prevCumGV, monthIdx, user, gen, ex);
    if (res.net < targetNet) lo = mid;
    else hi = mid;
    if (hi - lo < 0.00005) break;
  }
  return (lo + hi) / 2;
}

function resolveOvertime(ot) {
  const year = yearOf(ot.date);
  const user = getUserById(ot.userId, year);
  const [y, m, d] = ot.date.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay();
  const dayName = DAYS_TR[dow];
  const holiday = holidayOn(ot.date);
  const isWkHol = isDayWeekHoliday(dow, user.weekHoliday);
  const mults = settingsOf(year).multipliers;

  const holidayInfo = () => {
    const kind = holiday ? holiday.kind : 'resmi';
    if (kind === 'ikisi') return { badge: 'religious', coeff: Math.max(mults.holiday, mults.religious) };
    return kind === 'dini' ? { badge: 'religious', coeff: mults.religious } : { badge: 'holiday', coeff: mults.holiday };
  };

  let label = 'Hafta İçi';
  let coeff = mults.weekday;
  let badge = 'weekday';

  if (ot.type === 'Otomatik') {
    if (holiday) {
      ({ badge, coeff } = holidayInfo());
      label = `${badge === 'religious' ? 'Bayram Tatili' : 'Resmi Tatil'} (${holiday.name})`;
    } else if (isWkHol) {
      label = 'Hafta Tatili'; coeff = mults.weekend; badge = 'weekend';
    }
  } else if (ot.type === 'Hafta Tatili') {
    label = 'Hafta Tatili'; coeff = mults.weekend; badge = 'weekend';
  } else if (ot.type === 'Resmi Tatil') {
    label = 'Resmi Tatil'; coeff = mults.holiday; badge = 'holiday';
  } else if (ot.type === 'Bayram Tatili') {
    label = 'Bayram Tatili'; coeff = mults.religious; badge = 'religious';
  } else if (ot.type === 'Gece / Özel') {
    label = 'Gece / Özel'; coeff = mults.night; badge = 'night';
  }

  const rawMins = (Number(ot.hours) || 0) * 60 + (Number(ot.minutes) || 0);
  const eqMins = rawMins * coeff;
  return {
    ...ot, userName: user.name, monthIdx: m - 1, dayName, isWkHol,
    holidayVal: holiday ? holiday.val : 1,
    label, coeff, badge, rawMins, eqMins, ruleNote: '',
    rawHrs: rawMins / 60, eqHrs: eqMins / 60
  };
}

// Resmi/bayram tatili kuralı: gün içinde 1 saat çalışılsa bile tam gün (arifede yarım gün) sayılır,
// günlük süreyi aşan kısım fazla mesai katsayısıyla hesaplanır. Aynı günün kayıtları birlikte değerlendirilir.
function applyHolidayRule(list, gen) {
  if (!gen.holidayFullDay) return list;
  const groups = {};
  list.forEach(o => {
    if ((o.badge === 'holiday' || o.badge === 'religious') && o.rawMins > 0) (groups[o.date] ||= []).push(o);
  });
  Object.values(groups).forEach(items => {
    const total = items.reduce((s, o) => s + o.rawMins, 0);
    const coeff = Math.max(...items.map(o => o.coeff));
    const dayMins = items[0].holidayVal * gen.dailyHours * 60;
    const over = Math.max(0, total - dayMins);
    let eq = dayMins * coeff + over * Math.max(coeff, gen.multipliers.weekday);
    // Tatil, hafta tatiline denk gelirse yüksek olan uygulanır
    if (items[0].isWkHol) eq = Math.max(eq, total * gen.multipliers.weekend);
    items.forEach(o => {
      o.eqMins = eq * o.rawMins / total;
      o.eqHrs = o.eqMins / 60;
      const plain = Math.abs(o.eqMins - o.rawMins * o.coeff) < 0.5;
      o.ruleNote = plain ? '' : total < dayMins ? (items[0].holidayVal < 1 ? 'yarım gün sayıldı' : 'tam gün sayıldı') : over > 0 ? 'günlük süreyi aşan kısım fazla mesai' : 'hafta tatili katsayısı';
    });
  });
  return list;
}

// Ücretsiz iznin ilgili aya düşen gün sayısı. Ayın tamamı izinliyse ücret sıfırlanır.
function unpaidLeaveInMonth(user, monthIdx, gen) {
  const days = new Set();
  let all = 0;
  state.leaves.filter(l => l.userId === user.id && l.type === 'Ücretsiz İzin').forEach(l => {
    for (let d = 1; d <= daysInMonth(user.year, monthIdx); d++) {
      const iso = `${user.year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (iso >= l.start && iso < l.returnDate) days.add(iso);
    }
  });
  let deduct = 0;
  days.forEach(iso => {
    all++;
    const dow = new Date(iso + 'T00:00:00').getDay();
    if (gen.unpaidIncludesWeekHoliday) deduct += 1;
    else if (!isDayWeekHoliday(dow, user.weekHoliday)) deduct += 1 - (holidayOn(iso)?.val || 0);
  });
  return { days: deduct, fullMonth: all === daysInMonth(user.year, monthIdx) };
}

function computeUserPayroll(user) {
  const year = user.year;
  const gen = settingsOf(year);
  const ex = getExemptions(gen);

  const userOTs = applyHolidayRule(state.overtimes.filter(o => o.userId === user.id && inYear(o.date, year)).map(resolveOvertime), gen);
  const userExtras = state.extras.filter(e => e.userId === user.id && inYear(e.date, year));
  const userAbsences = state.absences.filter(a => a.userId === user.id && inYear(a.date, year));

  const months = [];
  let prevCumGV = 0;

  for (let m = 0; m < 12; m++) {
    const ov = user.monthOverrides[m] || { baseOverride: null, hoursOverride: null, primInput: 0 };

    // 1. Normal Hours D
    let D = Number(gen.fixedMonthlyHours) || 225;
    if (user.workType === 'Saatlik Ücret' && user.normalHoursMode === 'Takvim Günü (28/30/31)') {
      D = daysInMonth(year, m) * (Number(gen.dailyHours) || 7.5);
    }
    if (user.workType === 'Saatlik Ücret' && ov.hoursOverride !== null && ov.hoursOverride !== '') {
      D = Number(ov.hoursOverride); // 0 girilirse o ay çalışılmamış sayılır
    }

    // 2. Base Gross & Base Net
    const inputWage = (ov.baseOverride !== null && ov.baseOverride !== '') ? Number(ov.baseOverride) : Number(user.baseWage);
    const rawPeriodVal = user.workType === 'Aylık Maaş' ? inputWage : inputWage * D;

    let baseGross = 0;
    let baseNet = 0;
    if (user.agreementType === 'Net') {
      baseNet = rawPeriodVal;
      baseGross = solveGrossForNet(baseNet, prevCumGV, m, user, gen, ex);
    } else {
      baseGross = rawPeriodVal;
      baseNet = calcPayrollFromGross(baseGross, prevCumGV, m, user, gen, ex).net;
    }

    // 3. Brüt Ek Ödeme/Kesinti & Devamsızlık (Brüt)
    const mExtras = userExtras.filter(e => Number(e.date.split('-')[1]) - 1 === m);
    const extraGrossPay = mExtras.filter(e => e.flow === 'Ödeme (+)' && e.calcType === 'Brüt (Bordro)').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const extraGrossDed = mExtras.filter(e => e.flow === 'Kesinti (-)' && e.calcType === 'Brüt (Bordro)').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const extraNetPay = mExtras.filter(e => e.flow === 'Ödeme (+)' && e.calcType === 'Net (Ele Geçen)').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const extraNetDed = mExtras.filter(e => e.flow === 'Kesinti (-)' && e.calcType === 'Net (Ele Geçen)').reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const mAbsences = userAbsences.filter(a => Number(a.date.split('-')[1]) - 1 === m);
    const unpaid = unpaidLeaveInMonth(user, m, gen);
    const recordedAbsHours = mAbsences.reduce((s, a) => {
      const dayHrs = (Number(a.days) || 0) * (Number(gen.dailyHours) || 7.5);
      const timeHrs = (Number(a.hours) || 0) + (Number(a.minutes) || 0) / 60;
      return s + dayHrs + timeHrs;
    }, 0);
    const unpaidLeaveHours = unpaid.fullMonth ? D : unpaid.days * gen.dailyHours;
    const totalAbsHours = Math.min(D, recordedAbsHours + unpaidLeaveHours);
    // Saat ücreti (o ay normal saat 0 ise 225 saat üzerinden bulunur)
    let hourlyGross = 0;
    let hourlyNet = 0;
    if (D > 0) {
      hourlyGross = baseGross / D;
      hourlyNet = baseNet / D;
    } else if (user.agreementType === 'Net') {
      hourlyNet = inputWage;
      hourlyGross = solveGrossForNet(inputWage * 225, prevCumGV, m, user, gen, ex) / 225;
    } else {
      hourlyGross = inputWage;
      hourlyNet = calcPayrollFromGross(inputWage * 225, prevCumGV, m, user, gen, ex).net / 225;
    }
    const absenceGross = hourlyGross * totalAbsHours;

    let runningGross = Math.max(0, baseGross + extraGrossPay - extraGrossDed - absenceGross);
    let runningNet = calcPayrollFromGross(runningGross, prevCumGV, m, user, gen, ex).net;

    // 4. Prim (Girilen Prim)
    const primInput = Number(ov.primInput) || 0;
    let primGross = 0;
    let primNet = 0;
    if (primInput > 0) {
      if (user.agreementType === 'Net') {
        primNet = primInput;
        const gWithPrim = solveGrossForNet(runningNet + primNet, prevCumGV, m, user, gen, ex);
        primGross = Math.max(0, gWithPrim - runningGross);
      } else {
        primGross = primInput;
        const nWithPrim = calcPayrollFromGross(runningGross + primGross, prevCumGV, m, user, gen, ex).net;
        primNet = Math.max(0, nWithPrim - runningNet);
      }
      runningGross += primGross;
      runningNet = calcPayrollFromGross(runningGross, prevCumGV, m, user, gen, ex).net;
    }

    // 5. Fazla Mesai
    const mOTs = userOTs.filter(o => o.monthIdx === m);
    const totalRawOTMins = mOTs.reduce((s, o) => s + o.rawMins, 0);
    const totalEqOTHrs = mOTs.reduce((s, o) => s + o.eqHrs, 0);
    let otGross = 0;
    let otNet = 0;

    if (totalEqOTHrs > 0) {
      if (user.otMethod === 'Direkt Net') {
        otNet = hourlyNet * totalEqOTHrs;
        const gWithOT = solveGrossForNet(runningNet + otNet, prevCumGV, m, user, gen, ex);
        otGross = Math.max(0, gWithOT - runningGross);
      } else {
        otGross = hourlyGross * totalEqOTHrs;
        const nWithOT = calcPayrollFromGross(runningGross + otGross, prevCumGV, m, user, gen, ex).net;
        otNet = Math.max(0, nWithOT - runningNet);
      }
      runningGross += otGross;
    }

    // 6. Final Monthly Payroll
    const finalP = calcPayrollFromGross(runningGross, prevCumGV, m, user, gen, ex);
    const eleGecenNet = finalP.net + extraNetPay - extraNetDed;

    const otDetails = mOTs.map(o => {
      const ratio = totalEqOTHrs > 0 ? o.eqHrs / totalEqOTHrs : 0;
      return { ...o, grossPay: otGross * ratio, netPay: otNet * ratio };
    });

    months.push({
      monthIdx: m, monthName: MONTHS_TR[m], normalHours: D, inputWage,
      baseGross, baseNet, otGross, otNet, totalRawOTMins, totalEqOTHrs,
      primInput, primGross, primNet,
      extraGrossPay, extraGrossDed, extraNetPay, extraNetDed,
      absenceGross, totalAbsHours, unpaidLeaveHours,
      ...finalP, eleGecenNet, otDetails
    });

    prevCumGV = finalP.cumGV;
  }

  const totals = months.reduce((acc, m) => {
    acc.eleGecenNet += m.eleGecenNet;
    acc.gross += m.gross;
    acc.otNet += m.otNet;
    acc.otGross += m.otGross;
    acc.primNet += m.primNet;
    acc.primGross += m.primGross;
    acc.extraNetDiff += (m.extraNetPay - m.extraNetDed);
    acc.sgkIss += (m.sgkIsci + m.issizlik);
    acc.gv += m.odenecekGV;
    acc.dvBes += (m.odenecekDV + m.bes);
    acc.rawOTMins += m.totalRawOTMins;
    acc.eqOTMins += m.totalEqOTHrs * 60;
    return acc;
  }, { eleGecenNet: 0, gross: 0, otNet: 0, otGross: 0, primNet: 0, primGross: 0, extraNetDiff: 0, sgkIss: 0, gv: 0, dvBes: 0, rawOTMins: 0, eqOTMins: 0 });

  return { months, totals, ex };
}

// ============================================================================
// YILLIK İZİN HESAPLAMA (İŞBAŞI TARİHİ HARİÇ, ÇİFT DÜŞÜM YOK)
// ============================================================================
// year verilirse yalnızca o yıla düşen günler sayılır (yıl sonunu aşan izinler iki yıla bölünür)
// countHalf: arife gibi yarım günlerin çalışılan yarısı izinden düşülür mü?
function calcLeaveEntry(startIso, returnIso, user, year = null, countHalf = true) {
  if (!startIso || !returnIso) return { calendarDays: 0, weekHolDeduct: 0, officialHolDeduct: 0, netDays: 0, halfDays: [] };
  const s = new Date(startIso + 'T00:00:00');
  const r = new Date(returnIso + 'T00:00:00');
  if (r <= s) return { calendarDays: 0, weekHolDeduct: 0, officialHolDeduct: 0, netDays: 0, halfDays: [] };

  let calendarDays = 0;
  let weekHolDeduct = 0;
  let officialHolDeduct = 0;
  const halfDays = [];
  const curr = new Date(s);
  const skipWeekHol = settingsOf(user.year).excludeWeekHolidayInLeave;

  // Strict: iterate from Başlangıç to (İşbaşı - 1)
  while (curr < r) {
    if (year !== null && curr.getFullYear() !== year) { curr.setDate(curr.getDate() + 1); continue; }
    calendarDays++;
    const holiday = holidayOn(toISO(curr));
    const isWkHol = skipWeekHol && isDayWeekHoliday(curr.getDay(), user.weekHoliday);

    if (isWkHol) {
      weekHolDeduct += 1.0;
    } else if (holiday) {
      const half = holiday.val < 1;
      if (half) halfDays.push(toISO(curr));
      officialHolDeduct += half && !countHalf ? 1 : holiday.val;
    }
    curr.setDate(curr.getDate() + 1);
  }

  return {
    calendarDays,
    weekHolDeduct,
    officialHolDeduct,
    halfDays,
    netDays: Math.max(0, calendarDays - weekHolDeduct - officialHolDeduct)
  };
}

function computeUserLeaves(user) {
  const totalEntitlement = (Number(user.annualLeave) || 0) + (Number(user.carriedLeave) || 0);
  let usedAnnual = 0;
  let totalWkDeduct = 0;
  let totalOffDeduct = 0;

  const yStart = `${user.year}-01-01`, yEnd = `${user.year + 1}-01-01`;
  const list = state.leaves.filter(l => l.userId === user.id && l.start < yEnd && l.returnDate > yStart).sort((a, b) => b.start.localeCompare(a.start)).map(l => {
    const c = calcLeaveEntry(l.start, l.returnDate, user, user.year, l.halfDay !== false);
    c.partial = l.start < yStart || l.returnDate > yEnd;
    if (l.type === 'Yıllık İzin') {
      usedAnnual += c.netDays;
      totalWkDeduct += c.weekHolDeduct;
      totalOffDeduct += c.officialHolDeduct;
    }
    return { ...l, ...c };
  });

  return {
    annualLeave: Number(user.annualLeave) || 0,
    carriedLeave: Number(user.carriedLeave) || 0,
    totalEntitlement,
    usedAnnual,
    remaining: totalEntitlement - usedAnnual,
    totalWkDeduct,
    totalOffDeduct,
    list
  };
}

// ============================================================================
// UI RENDER & NAVIGATION
// ============================================================================
function setActiveTab(tab) {
  editing = null;
  state.activeTab = tab;
  saveState();
  renderAll();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateChrome(user) {
  const isHourly = user.workType === 'Saatlik Ücret';
  document.body.classList.toggle('theme-hourly', isHourly);
  document.getElementById('meta-theme-color').setAttribute('content', isHourly ? '#134E4A' : '#1B365D');

  document.getElementById('header-user-avatar').textContent = getInitials(user.name);
  document.getElementById('header-user-name').textContent = user.name;
  document.getElementById('header-user-badge').textContent = isHourly ? 'Saatlik' : 'Aylık';
  document.getElementById('header-subtitle').textContent = `${user.workType} • ${user.agreementType} • ${user.otMethod}`;

  document.querySelectorAll('.nav-btn').forEach(btn => {
    const own = btn.dataset.tab === state.activeTab;
    // Telefonda bu sayfalar Özet'in altındadır
    const act = own || (btn.dataset.tab === 'dashboard' && ['stats', 'exit'].includes(state.activeTab) && !matchMedia('(min-width: 1024px)').matches);
    btn.classList.toggle('text-primary', act);
    btn.classList.toggle('text-slate-400', !act);
  });
}

function renderAll() {
  const user = getActiveUser();
  updateChrome(user);
  const ys = document.getElementById('year-select');
  ys.innerHTML = yearList().map(y => `<option value="${y}" ${y === curYear() ? 'selected' : ''} class="text-slate-900">${y}</option>`).join('');
  const payroll = computeUserPayroll(user);
  const leaveSummary = computeUserLeaves(user);
  const main = document.getElementById('main-content');

  if (window.Drive) Drive.renderBanner();

  if (state.activeTab === 'dashboard') {
    main.innerHTML = renderDashboard(user, payroll, leaveSummary);
  } else if (state.activeTab === 'stats') {
    main.innerHTML = summaryHead(user, 'stats') + Stats.render(user);
  } else if (state.activeTab === 'exit') {
    main.innerHTML = summaryHead(user, 'exit') + ExitCalc.render(user);
  } else if (state.activeTab === 'months') {
    main.innerHTML = renderMonths(user, payroll);
  } else if (state.activeTab === 'overtime') {
    main.innerHTML = renderOvertime(user, payroll);
  } else if (state.activeTab === 'extras') {
    main.innerHTML = renderExtras(user);
  } else if (state.activeTab === 'leave') {
    main.innerHTML = renderLeave(user, leaveSummary);
    updateLeavePreview();
  } else if (state.activeTab === 'settings') {
    main.innerHTML = renderSettings(user, payroll);
  }
  applyEditForm();
}

// ----------------------------------------------------------------------------
// KAYIT DÜZENLEME: ekleme formu, seçilen kaydın bilgileriyle doldurulur
// ----------------------------------------------------------------------------
let editing = null; // null | { key, id }
const EDIT_FORMS = {
  overtimes: { fields: { user: 'userId', date: 'date', type: 'type', hrs: 'hours', mins: 'minutes', note: 'note' }, prefix: 'ot', title: 'Mesai Kaydını Düzenle', save: 'addOvertime()' },
  extras: { fields: { user: 'userId', flow: 'flow', cat: 'category', calc: 'calcType', date: 'date', amt: 'amount', note: 'note' }, prefix: 'ex', title: 'Ek Ödeme / Kesintiyi Düzenle', save: 'addExtra()' },
  absences: { fields: { user: 'userId', date: 'date', type: 'type', days: 'days', hrs: 'hours', mins: 'minutes', note: 'note' }, prefix: 'ab', title: 'Devamsızlığı Düzenle', save: 'addAbsence()' },
  leaves: { fields: { user: 'userId', start: 'start', return: 'returnDate', type: 'type', status: 'status', note: 'note' }, prefix: 'lv', title: 'İzni Düzenle', save: 'addLeave()' }
};

function editedRecord() { return editing ? state[editing.key].find(x => x.id === editing.id) || null : null; }

function editRecord(key, id) {
  if (!Object.hasOwn(EDIT_FORMS, key)) return;
  editing = { key, id };
  renderAll();
  document.querySelector('.split-form')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function cancelEdit() { editing = null; renderAll(); }

function applyEditForm() {
  if (!editing) return;
  const rec = editedRecord();
  const cfg = EDIT_FORMS[editing.key];
  const form = document.querySelector('.split-form');
  const saveBtn = form?.querySelector(`[data-click="${cfg.save}"]`);
  if (!rec || !saveBtn) { editing = null; return; }
  for (const [field, prop] of Object.entries(cfg.fields)) {
    const el = document.getElementById(`${cfg.prefix}-${field}`);
    el.value = rec[prop] ?? '';
    if (el.type === 'date' && el.min && el.value && el.value < el.min) el.min = `${el.value.slice(0, 4)}-01-01`;
  }
  form.classList.add('is-editing');
  form.querySelector('h2').textContent = cfg.title;
  saveBtn.textContent = 'Değişikliği Kaydet';
  const cancel = document.createElement('button');
  cancel.dataset.click = 'cancelEdit()';
  cancel.className = 'w-full py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold';
  cancel.textContent = 'Vazgeç';
  saveBtn.after(cancel);
  if (editing.key === 'leaves') {
    const hasHalf = calcLeaveEntry(rec.start, rec.returnDate, getUserById(rec.userId)).halfDays.length > 0;
    document.getElementById('lv-half').value = rec.halfDay === false ? 'hayir' : hasHalf ? 'evet' : '';
    updateLeavePreview();
  }
}

function recordButtons(key, id, del) {
  return `<div class="flex justify-end gap-1 shrink-0">
    <button data-click="editRecord('${key}','${id}')" class="px-2 py-1 rounded-lg text-[10px] font-bold text-primary">Düzenle</button>
    <button data-click="${del}('${id}')" class="px-2 py-1 rounded-lg text-[10px] font-bold text-red-500">Sil</button>
  </div>`;
}

// Yeni kaydı ekler; düzenleme açıksa aynı kaydın yerine yazar ve geri alma imkânı verir
function storeRecord(key, prefix, data, addedMsg) {
  const old = editing?.key === key ? editedRecord() : null;
  if (old) state[key] = state[key].map(x => x.id === old.id ? { ...old, ...data } : x);
  else state[key].push({ id: newId(prefix), ...data });
  state[key].forEach(x => { if (x.halfDay === undefined) delete x.halfDay; });
  editing = null;
  saveState();
  renderAll();
  if (!old) { showToast(addedMsg); return; }
  showToast('Kayıt güncellendi', () => {
    if (!state[key].some(x => x.id === old.id) || !state.users.some(u => u.id === old.userId)) return;
    state[key] = state[key].map(x => x.id === old.id ? old : x);
    saveState();
    renderAll();
  });
}

// ----------------------------------------------------------------------------
// TAB 1: ÖZET (DASHBOARD)
// ----------------------------------------------------------------------------
// Gizli mod: Özet ekranındaki tutarlar yıldızlı görünür (yalnızca bu cihazda, veriyi değiştirmez)
const MASK = '*****';
function moneyTRY(n) { return state.hideAmounts ? MASK : fmtTRY(n); }
function moneyShort(n) { return state.hideAmounts ? MASK : fmtNum(n, 0) + ' ₺'; }
function toggleHideAmounts() {
  state.hideAmounts = !state.hideAmounts;
  saveState();
  renderAll();
}

// Özet, İstatistik ve Tazminat sayfalarının ortak başlığı
function summaryHead(user, tab) {
  return `
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-xs font-extrabold text-slate-800 truncate">${esc(user.name)} • ${curYear()}</h2>
      <button id="hide-toggle" data-click="toggleHideAmounts()" aria-pressed="${state.hideAmounts}" class="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold ${state.hideAmounts ? 'bg-primary text-white border-transparent' : 'bg-white text-slate-600 border-slate-200'}">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>${state.hideAmounts ? '' : '<path stroke-linecap="round" d="M4 4l16 16"/>'}</svg>
        ${state.hideAmounts ? 'Tutarları Göster' : 'Tutarları Gizle'}
      </button>
    </div>
    <div class="st-tabs st-sub" role="group" aria-label="Özet sayfaları">
      ${[['dashboard', 'Özet'], ['stats', 'İstatistik'], ['exit', 'Tazminat']].map(([k, l]) => `<button data-click="setActiveTab('${k}')" aria-pressed="${k === tab}">${l}</button>`).join('')}
    </div>
  `;
}

function renderDashboard(user, payroll, leaveSummary) {
  const { months, totals } = payroll;
  const avgNet = totals.eleGecenNet / 12;
  const limitHrs = Number(settingsOf().annualOTLimit) || 270;
  const otHrs = totals.rawOTMins / 60;
  const limitPct = Math.min(100, (otHrs / limitHrs) * 100);
  const remMins = Math.max(0, limitHrs * 60 - totals.rawOTMins);
  const isOver = otHrs > limitHrs;
  const netExtraAndPrim = totals.primNet + totals.extraNetDiff;

  // SVG 12-Month Bar Chart
  const maxBar = Math.max(...months.map(m => m.eleGecenNet), 1);
  const barSvg = months.map((m, i) => {
    const x = i * 26 + 6;
    const hTotal = Math.max(3, (m.eleGecenNet / maxBar) * 100);
    const hOT = Math.min(hTotal, (m.otNet / maxBar) * 100);
    const hPrim = Math.min(hTotal - hOT, ((m.primNet + Math.max(0, m.extraNetPay)) / maxBar) * 100);
    return `
      <g>
        <rect x="${x}" y="${110 - hTotal}" width="16" height="${hTotal}" rx="3" fill="var(--primary)" opacity="0.88" />
        ${hOT > 0 ? `<rect x="${x}" y="${110 - hTotal}" width="16" height="${hOT}" rx="2" fill="#38BDF8" />` : ''}
        ${hPrim > 0 ? `<rect x="${x}" y="${110 - hTotal + hOT}" width="16" height="${hPrim}" fill="#A855F7" />` : ''}
        <text x="${x + 8}" y="124" text-anchor="middle" class="bar-label" font-size="8.5" fill="#64748B" font-weight="600">${m.monthName.slice(0, 3)}</text>
      </g>
    `;
  }).join('');

  // SVG Donut Breakdown
  const totalPie = Math.max(1, totals.eleGecenNet + totals.sgkIss + totals.gv + totals.dvBes);
  const segs = [
    { label: 'Ele Geçen Net', val: totals.eleGecenNet, color: 'var(--primary)' },
    { label: 'SGK + İşsizlik', val: totals.sgkIss, color: '#0284C7' },
    { label: 'Gelir Vergisi', val: totals.gv, color: '#F59E0B' },
    { label: 'Damga V. + BES', val: totals.dvBes, color: '#EF4444' }
  ];
  let cumPct = 0;
  const r = 42, circ = 2 * Math.PI * r;
  const donutCircles = segs.map(s => {
    const pct = s.val / totalPie;
    const dash = `${pct * circ} ${circ}`;
    const offset = -cumPct * circ;
    cumPct += pct;
    return `<circle cx="56" cy="56" r="${r}" fill="transparent" stroke="${s.color}" stroke-width="16" stroke-dasharray="${dash}" stroke-dashoffset="${offset}" transform="rotate(-90 56 56)" />`;
  }).join('');

  return `
    ${summaryHead(user, 'dashboard')}

    <!-- 6 KPI Cards -->
    <div class="kpi grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-2.5 lg:gap-4">
      <div class="bg-white p-3 rounded-2xl shadow-sm border border-slate-100">
        <span class="text-[9.5px] font-bold uppercase text-slate-400">Yıllık Ele Geçen Net</span>
        <div class="text-sm font-extrabold text-primary mt-0.5">${moneyTRY(totals.eleGecenNet)}</div>
        <div class="text-[10px] text-slate-500 mt-0.5">Brüt: ${moneyTRY(totals.gross)}</div>
      </div>
      <div class="bg-white p-3 rounded-2xl shadow-sm border border-slate-100">
        <span class="text-[9.5px] font-bold uppercase text-slate-400">Aylık Ortalama Net</span>
        <div class="text-sm font-extrabold text-emerald-700 mt-0.5">${moneyTRY(avgNet)}</div>
        <div class="text-[10px] text-slate-500 mt-0.5">${esc(user.dept)}</div>
      </div>
      <div class="bg-white p-3 rounded-2xl shadow-sm border border-slate-100">
        <span class="text-[9.5px] font-bold uppercase text-slate-400">Toplam Fazla Mesai</span>
        <div class="text-sm font-extrabold ${isOver ? 'text-red-600' : 'text-slate-800'} mt-0.5">${fmtHHMM(totals.rawOTMins)} <span class="text-[10px] font-semibold text-slate-400">/ ${limitHrs}:00</span></div>
        <div class="text-[10px] ${isOver ? 'text-red-600 font-bold' : 'text-slate-500'} mt-0.5">${isOver ? '⚠️ ${fmtNum(limitHrs, 0)} sa sınırı aşıldı!' : `Kalan: ${fmtHHMM(remMins)}`}</div>
      </div>
      <div class="bg-sky-50/90 p-3 rounded-2xl shadow-sm border border-sky-100">
        <span class="text-[9.5px] font-bold uppercase text-sky-700">Mesai Kazancı (Net)</span>
        <div class="text-sm font-extrabold text-sky-900 mt-0.5">${moneyTRY(totals.otNet)}</div>
        <div class="text-[10px] text-sky-700/80 mt-0.5">Brüt: ${moneyTRY(totals.otGross)}</div>
      </div>
      <div class="bg-purple-50/90 p-3 rounded-2xl shadow-sm border border-purple-100">
        <span class="text-[9.5px] font-bold uppercase text-purple-700">Net Prim &amp; Ek / Kes.</span>
        <div class="text-sm font-extrabold text-purple-900 mt-0.5">${moneyTRY(netExtraAndPrim)}</div>
        <div class="text-[10px] text-purple-700/80 mt-0.5">Prim: ${moneyTRY(totals.primNet)} • Ek: ${moneyTRY(totals.extraNetDiff)}</div>
      </div>
      <div class="bg-emerald-50/90 p-3 rounded-2xl shadow-sm border border-emerald-100">
        <span class="text-[9.5px] font-bold uppercase text-emerald-700">Kalan Yıllık İzin</span>
        <div class="text-sm font-extrabold text-emerald-900 mt-0.5">${fmtNum(leaveSummary.remaining, 1)} Gün</div>
        <div class="text-[10px] text-emerald-700/80 mt-0.5">Hak: ${leaveSummary.totalEntitlement} • Kullanılan: ${fmtNum(leaveSummary.usedAnnual, 1)}</div>
      </div>
    </div>

    <!-- 270 Saat Bar -->
    <div class="bg-white p-3 rounded-2xl shadow-sm border border-slate-100">
      <div class="flex justify-between text-[11px] font-bold mb-1">
        <span class="text-slate-700">Yıllık Mesai Sınırı (${limitHrs} sa)</span>
        <span class="${isOver ? 'text-red-600' : 'text-primary'}">%${fmtNum(limitPct, 1)}</span>
      </div>
      <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
        <div class="h-full rounded-full ${isOver ? 'bg-red-500' : 'bg-primary'}" style="width:${limitPct}%"></div>
      </div>
    </div>

    <!-- 12-Month Bar Chart -->
    <div class="grid md:grid-cols-2 lg:grid-cols-5 gap-3.5 lg:gap-4">
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 lg:col-span-3">
      <div class="flex items-center justify-between mb-2">
        <h2 class="text-xs font-extrabold text-slate-800">12 Aylık Kazanç Grafiği</h2>
        <div class="flex items-center gap-2 text-[9.5px] font-semibold text-slate-500">
          <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-sm bg-primary inline-block"></span>Net</span>
          <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-sm bg-sky-400 inline-block"></span>Mesai</span>
          <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-sm bg-purple-500 inline-block"></span>Prim/Ek</span>
        </div>
      </div>
      <svg viewBox="0 0 320 132" class="w-full h-auto">${barSvg}</svg>
    </div>

    <!-- Donut Breakdown Chart -->
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 lg:col-span-2 lg:flex lg:flex-col">
      <h2 class="text-xs font-extrabold text-slate-800 mb-2">Yıllık Kazanç &amp; Kesinti Dağılımı</h2>
      <div class="flex md:flex-col min-[1400px]:flex-row items-center gap-4 lg:flex-1 lg:justify-center">
        <svg viewBox="0 0 112 112" class="w-28 h-28 lg:w-40 lg:h-40 shrink-0">
          ${donutCircles}
          <text x="56" y="53" text-anchor="middle" font-size="9" fill="#64748B" font-weight="600">Net Oran</text>
          <text x="56" y="65" text-anchor="middle" font-size="11" fill="#0F172A" font-weight="800">${state.hideAmounts ? MASK : '%' + fmtNum((totals.eleGecenNet / totalPie) * 100, 1)}</text>
        </svg>
        <div class="flex-1 md:flex-none md:w-full min-[1400px]:flex-1 min-[1400px]:w-auto space-y-1.5 lg:space-y-3 text-[11px]">
          ${segs.map(s => `
            <div class="flex items-center justify-between">
              <span class="flex items-center gap-1.5 text-slate-600"><span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${s.color}"></span>${s.label}</span>
              <span class="font-bold text-slate-800">${moneyTRY(s.val)}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    </div>

    ${renderYearSummary(user)}

    <!-- Compact 12-Month Summary Table -->
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100">
      <h2 class="text-xs font-extrabold text-slate-800 mb-2">12 Aylık Özet Tablo</h2>
      <div class="overflow-x-auto">
        <table class="w-full text-[10.5px]">
          <thead>
            <tr class="text-slate-400 border-b border-slate-100 text-left">
              <th class="pb-1.5">Ay</th>
              <th class="pb-1.5 text-right">Brüt</th>
              <th class="pb-1.5 text-right">Mesai (N)</th>
              <th class="pb-1.5 text-center">Dilim</th>
              <th class="pb-1.5 text-right">Ele Geçen</th>
            </tr>
          </thead>
          <tbody>
            ${months.map(m => `
              <tr class="border-b border-slate-50">
                <td class="py-1.5 font-bold text-slate-700">${m.monthName.slice(0, 3)}</td>
                <td class="py-1.5 text-right text-slate-500">${moneyShort(m.gross)}</td>
                <td class="py-1.5 text-right text-sky-700 font-semibold">${m.otNet > 0 ? moneyShort(m.otNet) : '-'}</td>
                <td class="py-1.5 text-center">${state.hideAmounts ? '***' : `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold ${m.taxRate === 15 ? 'bg-emerald-100 text-emerald-800' : m.taxRate === 20 ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800'}">%${m.taxRate}</span>`}</td>
                <td class="py-1.5 text-right font-extrabold text-primary">${moneyTRY(m.eleGecenNet)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// Birden fazla yılda kayıt varsa yılları yan yana gösterir
function renderYearSummary(user) {
  const years = new Set(Object.keys(user.raw.years).map(Number));
  [...state.overtimes, ...state.extras, ...state.absences].forEach(x => { if (x.userId === user.id) years.add(yearOf(x.date)); });
  if (years.size < 2) return '';
  const rows = [...years].sort((a, b) => b - a).map(y => {
    const t = computeUserPayroll(userView(user.raw, y)).totals;
    return `
      <tr class="border-b border-slate-50">
        <td class="py-1.5"><button data-click="setActiveYear(${y})" class="font-bold ${y === curYear() ? 'text-primary' : 'text-slate-700 underline'}">${y}</button></td>
        <td class="py-1.5 text-right text-slate-500">${moneyShort(t.eleGecenNet / 12)}</td>
        <td class="py-1.5 text-right text-sky-700 font-semibold">${fmtHHMM(t.rawOTMins)}</td>
        <td class="py-1.5 text-right font-extrabold text-primary">${moneyShort(t.eleGecenNet)}</td>
      </tr>`;
  }).join('');
  return `
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100">
      <h2 class="text-xs font-extrabold text-slate-800 mb-2">Yıllara Göre</h2>
      <table class="w-full text-[10.5px]">
        <thead><tr class="text-slate-400 border-b border-slate-100 text-left"><th class="pb-1.5">Yıl</th><th class="pb-1.5 text-right">Aylık Ort. Net</th><th class="pb-1.5 text-right">Mesai</th><th class="pb-1.5 text-right">Yıllık Net</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

// ----------------------------------------------------------------------------
// TAB 2: 12 AY (BORDRO)
// ----------------------------------------------------------------------------
function renderMonths(user, payroll) {
  const { months } = payroll;
  const isHourly = user.workType === 'Saatlik Ücret';

  const items = months.map((m, idx) => {
    const isOpen = openMonthIdx === idx;
    const ov = user.monthOverrides[idx] || { baseOverride: null, hoursOverride: null, primInput: 0 };
    const badgeCls = m.taxRate === 15 ? 'bg-emerald-100 text-emerald-800' : m.taxRate === 20 ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800';

    return `
      <div class="accordion-item bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden ${isOpen ? 'open' : ''}">
        <button data-click="toggleMonth(${idx})" class="w-full p-3 flex items-center justify-between text-left active:bg-slate-50">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-primary-soft text-primary font-extrabold text-xs flex items-center justify-center">${String(idx + 1).padStart(2, '0')}</div>
            <div>
              <div class="flex items-center gap-1.5">
                <span class="text-xs font-extrabold text-slate-900">${m.monthName} ${curYear()}</span>
                <span class="px-1.5 py-0.5 rounded-md text-[9px] font-bold ${badgeCls}">%${m.taxRate}</span>
                ${isHourly ? `<span class="text-[10px] text-slate-400">${fmtNum(m.normalHours, 1)} sa</span>` : ''}
              </div>
              <div class="text-[10px] text-slate-500 mt-0.5">
                Brüt: ${fmtTRY(m.gross)} ${m.otNet > 0 ? `• <span class="text-sky-700 font-semibold">Mesai: +${fmtTRY(m.otNet)}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            <div class="text-right">
              <div class="text-xs font-extrabold text-primary">${fmtTRY(m.eleGecenNet)}</div>
              <div class="text-[9px] text-slate-400">Ele Geçen Net</div>
            </div>
            <svg class="accordion-chevron w-4 h-4 text-slate-400 transition-transform" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 9.25 12 15.5l6.5-6.25"/></svg>
          </div>
        </button>

        <div class="accordion-content border-t border-slate-100 bg-slate-50/70 p-3 space-y-2.5">
          <div class="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-x-3 lg:gap-x-8 gap-y-1 lg:gap-y-2 text-[10.5px] bg-white p-2.5 rounded-xl border border-slate-100">
            <div class="flex justify-between"><span class="text-slate-500">Baz Brüt:</span><span class="font-semibold">${fmtTRY(m.baseGross)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Normal Saat:</span><span class="font-semibold">${fmtNum(m.normalHours, 1)} sa</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Mesai (Brüt):</span><span class="font-semibold">${fmtTRY(m.otGross)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Mesai (Net):</span><span class="font-bold text-sky-700">${fmtTRY(m.otNet)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Prim (Brüt):</span><span class="font-semibold">${fmtTRY(m.primGross)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Prim (Net):</span><span class="font-bold text-purple-700">${fmtTRY(m.primNet)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Ek Öd/Kes (Brüt):</span><span class="font-semibold">${fmtTRY(m.extraGrossPay - m.extraGrossDed)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Ek Öd/Kes (Net):</span><span class="font-bold text-emerald-700">${fmtTRY(m.extraNetPay - m.extraNetDed)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Devamsızlık${m.unpaidLeaveHours > 0 ? ' + Ücr. İzin' : ''}:</span><span class="font-semibold text-red-600">-${fmtTRY(m.absenceGross)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">SGK Matrahı:</span><span class="font-semibold">${fmtTRY(m.sgkMatrah)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">SGK + İşsizlik:</span><span class="font-semibold">${fmtTRY(m.sgkIsci + m.issizlik)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Kümülatif GV:</span><span class="font-semibold">${fmtTRY(m.cumGV)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Hesaplanan GV:</span><span class="font-semibold">${fmtTRY(m.hesaplananGV)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">A.Ü. GV İstisnası:</span><span class="font-semibold text-emerald-700">${fmtTRY(m.gvIstisna)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Ödenecek GV:</span><span class="font-semibold text-red-600">${fmtTRY(m.odenecekGV)}</span></div>
            <div class="flex justify-between"><span class="text-slate-500">Damga V. / BES:</span><span class="font-semibold">${fmtTRY(m.odenecekDV)} / ${fmtTRY(m.bes)}</span></div>
          </div>

          <div class="grid ${isHourly ? 'grid-cols-3' : 'grid-cols-2'} gap-2">
            <div>
              <label class="text-[9.5px] font-semibold text-slate-500 block mb-0.5">Ara Zam / Özel Baz</label>
              <input type="number" step="0.01" placeholder="${user.baseWage}" value="${ov.baseOverride !== null ? ov.baseOverride : ''}" data-change="updateMonthOv(${idx}, 'baseOverride', this.value)" class="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold" />
            </div>
            ${isHourly ? `
              <div>
                <label class="text-[9.5px] font-semibold text-slate-500 block mb-0.5">Özel Normal Saat</label>
                <input type="number" step="0.5" placeholder="${m.normalHours}" value="${ov.hoursOverride !== null ? ov.hoursOverride : ''}" data-change="updateMonthOv(${idx}, 'hoursOverride', this.value)" class="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold" />
              </div>
            ` : ''}
            <div>
              <label class="text-[9.5px] font-semibold text-slate-500 block mb-0.5">Girilen Prim (${user.agreementType})</label>
              <input type="number" step="0.01" placeholder="0" value="${ov.primInput || ''}" data-change="updateMonthOv(${idx}, 'primInput', this.value)" class="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold" />
            </div>
          </div>
          <button data-click="applyRaiseForward(${idx})" class="w-full py-1.5 rounded-lg bg-primary-soft text-primary text-[10.5px] font-bold">
            Bu Aydaki Özel Baz Tutarı Aralık'a Kadar Uygula
          </button>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="flex items-center justify-between">
      <h2 class="text-xs font-extrabold text-slate-800">${esc(user.name)} — ${curYear()} Bordrosu</h2>
      <button data-click="exportPayrollCSV()" class="px-3 py-1.5 rounded-xl bg-primary text-white text-[11px] font-bold flex items-center gap-1 shadow-sm">
        CSV İndir (Excel)
      </button>
    </div>
    <div class="space-y-2">${items}</div>
  `;
}

function toggleMonth(idx) {
  openMonthIdx = openMonthIdx === idx ? null : idx;
  renderAll();
}

function updateMonthOv(idx, field, val) {
  const ov = editableTerms(getActiveUser().raw).monthOverrides[idx];
  if (field === 'primInput') ov.primInput = toNum(val);
  else ov[field] = val === '' ? null : toNum(val);
  saveState();
  renderAll();
  showToast('Ay bilgisi güncellendi');
}

function applyRaiseForward(startIdx) {
  const user = editableTerms(getActiveUser().raw);
  const val = user.monthOverrides[startIdx].baseOverride;
  if (val === null || val === '') { showToast('Önce bu ay için Özel Baz girin'); return; }
  for (let i = startIdx; i < 12; i++) user.monthOverrides[i].baseOverride = val;
  saveState();
  renderAll();
  showToast(`${MONTHS_TR[startIdx]} – Aralık arası uygulandı`);
}

function exportPayrollCSV() {
  const user = getActiveUser();
  const { months } = computeUserPayroll(user);
  const headers = ['Ay', 'Normal Saat', 'Baz Brüt', 'Mesai Brüt', 'Mesai Net', 'Prim Brüt', 'Prim Net', 'Ek Öd/Kes Net', 'Devamsızlık Brüt', 'Toplam Brüt', 'SGK+İşs', 'Ödenecek GV', 'Damga V.', 'BES', 'Ele Geçen Net'];
  const n = v => v.toFixed(2).replace('.', ','); // Türkçe Excel ondalık virgül bekler
  const rows = [headers.join(';')];
  months.forEach(m => {
    rows.push([
      m.monthName, n(m.normalHours), n(m.baseGross), n(m.otGross), n(m.otNet),
      n(m.primGross), n(m.primNet), n(m.extraNetPay - m.extraNetDed),
      n(m.absenceGross), n(m.gross), n(m.sgkIsci + m.issizlik),
      n(m.odenecekGV), n(m.odenecekDV), n(m.bes), n(m.eleGecenNet)
    ].join(';'));
  });
  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Bordro_${user.name.replace(/[^\p{L}\p{N}]+/gu, '_')}_${curYear()}.csv`;
  a.click();
  showToast('CSV bordro indirildi');
}

// ----------------------------------------------------------------------------
// TAB 3: MESAİ (FAZLA MESAİ TAKİBİ)
// ----------------------------------------------------------------------------
function renderOvertime(user) {
  // Compute payroll for all users if showing all, else active user
  const usersToCalc = state.otFilterAll ? userViews() : [user];
  const allOTs = usersToCalc.flatMap(u => computeUserPayroll(u).months.flatMap(m => m.otDetails))
    .sort((a, b) => b.date.localeCompare(a.date));

  const totRawMins = allOTs.reduce((s, o) => s + o.rawMins, 0);
  const totEqMins = allOTs.reduce((s, o) => s + o.eqMins, 0);
  const totGross = allOTs.reduce((s, o) => s + o.grossPay, 0);
  const totNet = allOTs.reduce((s, o) => s + o.netPay, 0);

  const listHtml = allOTs.length === 0
    ? `<div class="bg-white p-6 rounded-2xl text-center text-xs text-slate-400 border border-slate-100">Henüz mesai kaydı bulunmuyor.</div>`
    : allOTs.map(o => {
        const badgeCls = o.badge === 'religious' ? 'bg-emerald-100 text-emerald-800' : o.badge === 'holiday' ? 'bg-amber-100 text-amber-800' : o.badge === 'weekend' ? 'bg-purple-100 text-purple-800' : 'bg-slate-100 text-slate-700';
        return `
          <div class="bg-white p-3 rounded-2xl shadow-sm border border-slate-100 flex items-center justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                ${state.otFilterAll ? `<span class="px-1.5 py-0.5 rounded bg-primary-soft text-primary text-[9px] font-extrabold">${esc(o.userName)}</span>` : ''}
                <span class="text-xs font-extrabold text-slate-900">${fmtDateTR(o.date)}</span>
                <span class="text-[10px] text-slate-400">${o.dayName}</span>
                <span class="px-1.5 py-0.5 rounded-md text-[9px] font-bold ${badgeCls}">${esc(o.label)}</span>
              </div>
              <div class="text-[11px] text-slate-600 mt-0.5">
                Süre: <strong>${fmtHHMM(o.rawMins)}</strong> ${o.ruleNote ? '→' : `× ${fmtNum(o.coeff, 2)} =`} <strong>${fmtHHMM(o.eqMins)}</strong>${o.ruleNote ? ` <span class="text-[10px] text-slate-400">(kat. ${fmtNum(o.coeff, 2)}, ${o.ruleNote})</span>` : ''}
              </div>
              ${o.note ? `<div class="text-[10px] text-slate-400 truncate">${esc(o.note)}</div>` : ''}
            </div>
            <div class="text-right shrink-0">
              <div class="text-xs font-extrabold text-sky-700">+${fmtTRY(o.netPay)}</div>
              <div class="text-[9.5px] text-slate-400">Brüt: ${fmtTRY(o.grossPay)}</div>
              ${recordButtons('overtimes', o.id, 'deleteOvertime')}
            </div>
          </div>
        `;
      }).join('');

  return `
    <div class="split">
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 space-y-2.5 split-form">
      <h2 class="text-xs font-extrabold text-slate-800 uppercase tracking-wider">+ Yeni Fazla Mesai Ekle</h2>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Personel</label>
          <select id="ot-user" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white">
            ${state.users.map(u => `<option value="${u.id}" ${u.id === user.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Tarih</label>
          <input id="ot-date" type="date" min="${curYear()}-01-01" max="${curYear()}-12-31" value="${formDate()}" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold" />
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Tür Seçimi</label>
          <select id="ot-type" class="w-full px-2 py-2 rounded-xl border border-slate-200 text-[11px] font-semibold bg-white">
            ${OT_TYPES.map(t => `<option value="${t}">${t}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Saat</label>
          <input id="ot-hrs" type="number" min="0" max="24" value="2" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold" />
        </div>
        <div>
          <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Dakika</label>
          <input id="ot-mins" type="number" min="0" max="59" value="30" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold" />
        </div>
      </div>
      <input id="ot-note" type="text" maxlength="200" placeholder="Açıklama (Örn: Arıza bakım mesaisi)" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
      <button data-click="addOvertime()" class="w-full py-2.5 rounded-xl bg-primary text-white text-xs font-bold shadow-sm">Mesai Kaydet</button>
    </div>

    <div class="space-y-3.5 min-w-0">
    <!-- Filter Toggle -->
    <div class="flex items-center justify-between">
      <span class="text-xs font-bold text-slate-700">Kayıtlar (${allOTs.length})</span>
      <div class="flex gap-1">
        <button data-click="setOTFilter(false)" class="px-2.5 py-1 rounded-lg text-[10px] font-bold ${!state.otFilterAll ? 'bg-primary text-white' : 'bg-white text-slate-500 border border-slate-200'}">Sadece Aktif</button>
        <button data-click="setOTFilter(true)" class="px-2.5 py-1 rounded-lg text-[10px] font-bold ${state.otFilterAll ? 'bg-primary text-white' : 'bg-white text-slate-500 border border-slate-200'}">Tüm Personel</button>
      </div>
    </div>

    <div class="space-y-2">${listHtml}</div>

    <!-- Totals Bar -->
    <div class="bg-slate-900 text-white p-3 rounded-2xl flex items-center justify-between text-xs">
      <div>
        <div class="text-[9.5px] text-slate-400">TOPLAM SÜRE / EŞDEĞER</div>
        <div class="font-extrabold">${fmtHHMM(totRawMins)} <span class="text-slate-400">/</span> ${fmtHHMM(totEqMins)}</div>
      </div>
      <div class="text-right">
        <div class="text-[9.5px] text-sky-300">NET / BRÜT MESAİ</div>
        <div class="font-extrabold text-sky-300">${fmtTRY(totNet)} <span class="text-[10px] text-slate-400 font-normal">(${fmtTRY(totGross)})</span></div>
      </div>
    </div>
    </div>
    </div>
  `;
}

function setOTFilter(all) {
  state.otFilterAll = all;
  saveState();
  renderAll();
}

function addOvertime() {
  const userId = document.getElementById('ot-user').value;
  const date = document.getElementById('ot-date').value;
  const type = document.getElementById('ot-type').value;
  const hours = Number(document.getElementById('ot-hrs').value) || 0;
  const minutes = Number(document.getElementById('ot-mins').value) || 0;
  const note = document.getElementById('ot-note').value.trim();

  if (!checkDate(date)) return;
  if (hours < 0 || minutes < 0 || minutes > 59 || hours * 60 + minutes > 24 * 60) { showToast('Süre 0–24 saat, dakika 0–59 olmalı'); return; }
  if (hours === 0 && minutes === 0) { showToast('Süre 00:00 olamaz'); return; }
  const dayTotal = state.overtimes.filter(o => o.userId === userId && o.date === date && o !== editedRecord()).reduce((t, o) => t + o.hours * 60 + o.minutes, 0);
  if (dayTotal + hours * 60 + minutes > 24 * 60) { showToast('Bu güne girilen toplam süre 24 saati aşıyor'); return; }
  lastFormDate = date;

  storeRecord('overtimes', 'ot', { userId, date, type, hours, minutes, note }, 'Mesai eklendi');
}

// Tek kaydı siler, birkaç saniye geri alma imkânı verir
function deleteRecord(key, id, msg) {
  const item = state[key].find(x => x.id === id);
  if (!item) return;
  state[key] = state[key].filter(x => x.id !== id);
  saveState();
  renderAll();
  showToast(msg, () => {
    if (state[key].some(x => x.id === id) || !state.users.some(u => u.id === item.userId)) return;
    state[key].push(item);
    saveState();
    renderAll();
  });
}

function deleteOvertime(id) { deleteRecord('overtimes', id, 'Mesai silindi'); }

// ----------------------------------------------------------------------------
// TAB 4: EK ÖDEMELER, KESİNTİLER & DEVAMSIZLIK
// ----------------------------------------------------------------------------
function renderExtras(user) {
  const sub = state.extrasSubTab;
  const userExtras = state.extras.filter(e => e.userId === user.id && inYear(e.date)).sort((a, b) => b.date.localeCompare(a.date));
  const userAbs = state.absences.filter(a => a.userId === user.id && inYear(a.date)).sort((a, b) => b.date.localeCompare(a.date));

  const subNav = `
    <div class="bg-slate-200/80 p-1 rounded-xl grid grid-cols-2 gap-1 lg:max-w-xl">
      <button data-click="setExtrasSub('allowances')" class="py-1.5 rounded-lg text-[11px] font-bold transition-all ${sub === 'allowances' ? 'bg-white text-primary shadow-sm' : 'text-slate-600'}">Yol / Ek Ödeme &amp; Kesinti</button>
      <button data-click="setExtrasSub('absences')" class="py-1.5 rounded-lg text-[11px] font-bold transition-all ${sub === 'absences' ? 'bg-white text-primary shadow-sm' : 'text-slate-600'}">Devamsızlık / Eksik</button>
    </div>
  `;

  if (sub === 'allowances') {
    const listHtml = userExtras.length === 0
      ? `<div class="bg-white p-6 rounded-2xl text-center text-xs text-slate-400 border border-slate-100">Kayıt bulunmuyor.</div>`
      : userExtras.map(e => {
          const isPay = e.flow === 'Ödeme (+)';
          return `
            <div class="bg-white p-3 rounded-2xl shadow-sm border border-slate-100 flex items-center justify-between gap-2">
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="px-2 py-0.5 rounded-md text-[10px] font-extrabold ${isPay ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}">${e.flow}</span>
                  <span class="text-xs font-bold text-slate-800">${e.category}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-semibold">${e.calcType === 'Net (Ele Geçen)' ? 'Net' : 'Brüt'}</span>
                </div>
                <div class="text-[10px] text-slate-400 mt-0.5">${fmtDateTR(e.date)} ${e.note ? `• ${esc(e.note)}` : ''}</div>
              </div>
              <div class="text-right shrink-0">
                <div class="text-xs font-extrabold ${isPay ? 'text-emerald-700' : 'text-red-600'}">${isPay ? '+' : '-'}${fmtTRY(e.amount)}</div>
                ${recordButtons('extras', e.id, 'deleteExtra')}
              </div>
            </div>
          `;
        }).join('');

    return `
      ${subNav}
      <div class="split">
      <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 space-y-2.5 split-form">
        <h2 class="text-xs font-extrabold text-slate-800 uppercase">+ Yeni Ek Ödeme / Kesinti</h2>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Personel</label>
            <select id="ex-user" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white">
              ${state.users.map(u => `<option value="${u.id}" ${u.id === user.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">İşlem Türü</label>
            <select id="ex-flow" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white">
              <option value="Ödeme (+)">Ödeme (+)</option>
              <option value="Kesinti (-)">Kesinti (-)</option>
            </select>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Kategori</label>
            <select id="ex-cat" class="w-full px-2 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
              ${EXTRA_CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Hesap Türü</label>
            <select id="ex-calc" class="w-full px-2 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
              <option value="Net (Ele Geçen)">Net (Ele Geçen)</option>
              <option value="Brüt (Bordro)">Brüt (Bordro)</option>
            </select>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Tarih</label>
            <input id="ex-date" type="date" min="${curYear()}-01-01" max="${curYear()}-12-31" value="${formDate()}" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold" />
          </div>
          <div>
            <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Tutar (₺)</label>
            <input id="ex-amt" type="number" step="0.01" placeholder="0" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold" />
          </div>
        </div>
        <input id="ex-note" type="text" maxlength="200" placeholder="Açıklama (Örn: Yol yardımı, avans)" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
        <button data-click="addExtra()" class="w-full py-2.5 rounded-xl bg-primary text-white text-xs font-bold shadow-sm">Kaydet</button>
      </div>
      <div class="space-y-2 min-w-0">${listHtml}</div>
      </div>
    `;
  } else {
    const listHtml = userAbs.length === 0
      ? `<div class="bg-white p-6 rounded-2xl text-center text-xs text-slate-400 border border-slate-100">Devamsızlık / eksik çalışma kaydı yok.</div>`
      : userAbs.map(a => `
          <div class="bg-white p-3 rounded-2xl shadow-sm border border-slate-100 flex items-center justify-between gap-2">
            <div>
              <div class="flex items-center gap-1.5">
                <span class="text-xs font-extrabold text-slate-900">${fmtDateTR(a.date)}</span>
                <span class="px-2 py-0.5 rounded-md bg-red-100 text-red-800 text-[10px] font-bold">${a.type}</span>
              </div>
              <div class="text-[11px] text-slate-600 mt-0.5">Eksik: <strong>${a.days || 0} gün</strong> + <strong>${fmtHHMM((a.hours || 0) * 60 + (a.minutes || 0))}</strong></div>
              ${a.note ? `<div class="text-[10px] text-slate-400">${esc(a.note)}</div>` : ''}
            </div>
            ${recordButtons('absences', a.id, 'deleteAbsence')}
          </div>
        `).join('');

    return `
      ${subNav}
      <div class="split">
      <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 space-y-2.5 split-form">
        <h2 class="text-xs font-extrabold text-slate-800 uppercase">+ Devamsızlık / Eksik Çalışma</h2>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Personel</label>
            <select id="ab-user" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white">
              ${state.users.map(u => `<option value="${u.id}" ${u.id === user.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Tarih</label>
            <input id="ab-date" type="date" min="${curYear()}-01-01" max="${curYear()}-12-31" value="${formDate()}" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold" />
          </div>
        </div>
        <div>
          <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Kesinti Türü</label>
          <select id="ab-type" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
            ${ABSENCE_TYPES.map(t => `<option value="${t}">${t}</option>`).join('')}
          </select>
        </div>
        <div class="grid grid-cols-3 gap-2">
          <div><label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Eksik Gün</label><input id="ab-days" type="number" min="0" value="1" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold" /></div>
          <div><label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Saat</label><input id="ab-hrs" type="number" min="0" value="0" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold" /></div>
          <div><label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Dakika</label><input id="ab-mins" type="number" min="0" max="59" value="0" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold" /></div>
        </div>
        <input id="ab-note" type="text" maxlength="200" placeholder="Açıklama" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
        <button data-click="addAbsence()" class="w-full py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold shadow-sm">Devamsızlık Kaydet</button>
      </div>
      <div class="space-y-2 min-w-0">${listHtml}</div>
      </div>
    `;
  }
}

function setExtrasSub(s) { editing = null; state.extrasSubTab = s; saveState(); renderAll(); }

function addExtra() {
  const userId = document.getElementById('ex-user').value;
  const flow = document.getElementById('ex-flow').value;
  const category = document.getElementById('ex-cat').value;
  const calcType = document.getElementById('ex-calc').value;
  const date = document.getElementById('ex-date').value;
  const amount = Number(document.getElementById('ex-amt').value) || 0;
  const note = document.getElementById('ex-note').value.trim();

  if (!checkDate(date)) return;
  if (amount <= 0) { showToast('Geçerli bir tutar girin'); return; }
  lastFormDate = date;
  storeRecord('extras', 'ex', { userId, flow, category, calcType, date, amount, note }, 'Kayıt eklendi');
}

function deleteExtra(id) { deleteRecord('extras', id, 'Kayıt silindi'); }

function addAbsence() {
  const userId = document.getElementById('ab-user').value;
  const date = document.getElementById('ab-date').value;
  const type = document.getElementById('ab-type').value;
  const days = Number(document.getElementById('ab-days').value) || 0;
  const hours = Number(document.getElementById('ab-hrs').value) || 0;
  const minutes = Number(document.getElementById('ab-mins').value) || 0;
  const note = document.getElementById('ab-note').value.trim();

  if (!checkDate(date)) return;
  if (days < 0 || days > 31 || hours < 0 || minutes < 0 || minutes > 59) { showToast('Eksik süre geçersiz'); return; }
  if (days === 0 && hours === 0 && minutes === 0) { showToast('Eksik süre girin'); return; }
  lastFormDate = date;
  storeRecord('absences', 'ab', { userId, date, type, days, hours, minutes, note }, 'Devamsızlık kaydedildi');
}

function deleteAbsence(id) { deleteRecord('absences', id, 'Devamsızlık silindi'); }

// ----------------------------------------------------------------------------
// TAB 5: İZİN (İŞBAŞI TARİHİ HARİÇ YILLIK İZİN)
// ----------------------------------------------------------------------------
function renderLeave(user, ls) {
  const listHtml = ls.list.length === 0
    ? `<div class="bg-white p-6 rounded-2xl text-center text-xs text-slate-400 border border-slate-100">İzin kaydı bulunmuyor.</div>`
    : ls.list.map(lv => `
        <div class="bg-white p-3 rounded-2xl shadow-sm border border-slate-100 space-y-2">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-xs font-extrabold text-slate-900">${fmtDateTR(lv.start)} → İşbaşı: ${fmtDateTR(lv.returnDate)}</span>
              <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9.5px] font-bold">${lv.type}</span>
              <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9.5px] font-semibold">${lv.status}</span>
            </div>
            ${recordButtons('leaves', lv.id, 'deleteLeave')}
          </div>
          <div class="grid grid-cols-4 gap-1.5 text-center bg-slate-50 rounded-xl p-1.5 text-[10.5px]">
            <div><span class="text-slate-400 block text-[9px]">Takvim</span><strong>${lv.calendarDays}</strong></div>
            <div><span class="text-purple-600 block text-[9px]">Hafta Tat.</span><strong class="text-purple-700">-${fmtNum(lv.weekHolDeduct, 1)}</strong></div>
            <div><span class="text-amber-600 block text-[9px]">Resmi Tat.</span><strong class="text-amber-700">-${fmtNum(lv.officialHolDeduct, 1)}</strong></div>
            <div><span class="text-emerald-600 block text-[9px]">Net İzin</span><strong class="text-emerald-700">${fmtNum(lv.netDays, 1)}</strong></div>
          </div>
          ${lv.halfDay === false && lv.halfDays.length ? `<div class="text-[10px] text-slate-500">Yarım gün izinden düşülmedi.</div>` : ''}
          ${lv.partial ? `<div class="text-[10px] text-slate-500">İki yıla yayılıyor, yalnızca ${curYear()} yılına düşen günler gösteriliyor.</div>` : ''}
          ${lv.note ? `<div class="text-[10px] text-slate-400">${esc(lv.note)}</div>` : ''}
        </div>
      `).join('');

  return `
    <!-- KPI Strip -->
    <div class="grid grid-cols-4 gap-1.5 lg:gap-4 text-center">
      <div class="bg-white p-2 rounded-xl border border-slate-100"><span class="text-[8.5px] font-bold text-slate-400 block">HAK+DEVİR</span><span class="text-xs font-extrabold text-slate-800">${ls.annualLeave}+${fmtNum(ls.carriedLeave, ls.carriedLeave % 1 ? 1 : 0)}=${fmtNum(ls.totalEntitlement, ls.totalEntitlement % 1 ? 1 : 0)}</span></div>
      <div class="bg-white p-2 rounded-xl border border-slate-100"><span class="text-[8.5px] font-bold text-slate-400 block">KULLANILAN</span><span class="text-xs font-extrabold text-primary">${fmtNum(ls.usedAnnual, 1)}</span></div>
      <div class="bg-emerald-50 p-2 rounded-xl border border-emerald-100"><span class="text-[8.5px] font-bold text-emerald-700 block">KALAN İZİN</span><span class="text-xs font-extrabold text-emerald-900">${fmtNum(ls.remaining, 1)} gün</span></div>
      <div class="bg-amber-50 p-2 rounded-xl border border-amber-100"><span class="text-[8.5px] font-bold text-amber-700 block">DÜŞÜLEN</span><span class="text-xs font-extrabold text-amber-900">${fmtNum(ls.totalWkDeduct + ls.totalOffDeduct, 1)} gün</span></div>
    </div>

    <!-- Form -->
    <div class="split">
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 space-y-2.5 split-form">
      <h2 class="text-xs font-extrabold text-slate-800 uppercase">+ Yeni İzin Ekle (İşbaşı Hariç)</h2>
      <div>
        <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Personel</label>
        <select id="lv-user" data-change="updateLeavePreview()" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white">
          ${state.users.map(u => `<option value="${u.id}" ${u.id === user.id ? 'selected' : ''}>${esc(u.name)} (${userView(u).weekHoliday})</option>`).join('')}
        </select>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">İzin Başlangıç</label>
          <input id="lv-start" type="date" min="${curYear()}-01-01" max="${curYear()}-12-31" value="${formDate()}" data-change="updateLeavePreview()" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold" />
        </div>
        <div>
          <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">İşbaşı Tarihi (Sayılmaz)</label>
          <input id="lv-return" type="date" min="${curYear()}-01-02" max="${curYear() + 1}-12-31" value="" data-change="updateLeavePreview()" class="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold" />
        </div>
      </div>
      <div id="lv-preview" class="bg-emerald-50 border border-emerald-100 rounded-xl p-2 text-[10.5px] text-emerald-900 font-medium"></div>
      <input id="lv-half" type="hidden" value="" />
      <div id="lv-half-box" class="hidden bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
        <p id="lv-half-text" class="text-xs text-amber-900 font-semibold leading-relaxed"></p>
        <div class="grid grid-cols-2 gap-2">
          <button data-click="setLeaveHalf('evet')" data-half="evet">Evet, düş</button>
          <button data-click="setLeaveHalf('hayir')" data-half="hayir">Hayır, düşme</button>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <select id="lv-type" data-change="updateLeavePreview()" class="w-full px-2 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
          ${LEAVE_TYPES.map(t => `<option>${t}</option>`).join('')}
        </select>
        <select id="lv-status" class="w-full px-2 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
          <option>Kullanıldı</option><option>Onaylandı</option><option selected>Planlandı</option>
        </select>
      </div>
      <input id="lv-note" type="text" maxlength="200" placeholder="Açıklama" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
      <button data-click="addLeave()" class="w-full py-2.5 rounded-xl bg-primary text-white text-xs font-bold shadow-sm">İzin Kaydet</button>
    </div>

    <div class="space-y-2 min-w-0">${listHtml}</div>
    </div>
  `;
}

function updateLeavePreview() {
  const uid = document.getElementById('lv-user')?.value;
  const s = document.getElementById('lv-start')?.value;
  const r = document.getElementById('lv-return')?.value;
  const box = document.getElementById('lv-preview');
  if (!box) return;
  const halfBox = document.getElementById('lv-half-box');
  halfBox.classList.add('hidden');
  if (!s || !r) { box.textContent = 'Başlangıç ve işbaşı tarihini seçin.'; return; }
  const answer = document.getElementById('lv-half').value;
  const u = getUserById(uid);
  const c = calcLeaveEntry(s, r, u, null, answer !== 'hayir');
  const ask = document.getElementById('lv-type').value === 'Yıllık İzin' && c.halfDays.length > 0;
  halfBox.classList.toggle('hidden', !ask);
  if (ask) {
    const names = c.halfDays.map(d => `${fmtDateTR(d)} ${holidayOn(d).name}`).join(', ');
    document.getElementById('lv-half-text').textContent =
      `İzninizde yarım gün tatil var: ${names}. Bu yarım gün${c.halfDays.length > 1 ? 'ler' : ''} yıllık izinden düşülsün mü?`;
    halfBox.querySelectorAll('[data-half]').forEach(btn => {
      const on = btn.dataset.half === answer;
      btn.setAttribute('aria-pressed', on);
      btn.className = `w-full py-2.5 rounded-xl text-xs font-bold ${on ? 'bg-primary text-white' : 'bg-white text-slate-700 border border-slate-200'}`;
    });
  }
  const net = ask && !answer ? `${fmtNum(calcLeaveEntry(s, r, u, null, false).netDays, 1)} veya ${fmtNum(c.netDays, 1)}` : fmtNum(c.netDays, 1);
  const unpaidNote = document.getElementById('lv-type')?.value === 'Ücretsiz İzin'
    ? `<div class="mt-1 text-red-700">Ücretsiz izin maaştan otomatik düşülür. Aynı günler için ayrıca devamsızlık girmeyin.</div>` : '';
  box.innerHTML = `Takvim: <strong>${c.calendarDays} gün</strong> • Hafta Tatili: <strong>-${fmtNum(c.weekHolDeduct, 1)}</strong> • Resmi Tatil: <strong>-${fmtNum(c.officialHolDeduct, 1)}</strong> → Net İzin: <strong>${net} gün</strong>${unpaidNote}`;
}

function setLeaveHalf(v) {
  document.getElementById('lv-half').value = v;
  updateLeavePreview();
}

function addLeave() {
  const userId = document.getElementById('lv-user').value;
  const start = document.getElementById('lv-start').value;
  const returnDate = document.getElementById('lv-return').value;
  const type = document.getElementById('lv-type').value;
  const status = document.getElementById('lv-status').value;
  const note = document.getElementById('lv-note').value.trim();

  if (!checkDate(start)) return;
  if (!isValidISO(returnDate) || returnDate <= start) { showToast('İşbaşı tarihi başlangıçtan sonra olmalıdır'); return; }
  if (returnDate > `${curYear() + 1}-12-31`) { showToast('İşbaşı tarihi çok ileri'); return; }
  const clash = state.leaves.find(l => l !== editedRecord() && l.userId === userId && start < l.returnDate && l.start < returnDate);
  if (clash) { showToast(`Çakışan izin var: ${fmtDateTR(clash.start)} – ${fmtDateTR(clash.returnDate)}`); return; }
  const answer = document.getElementById('lv-half').value;
  const ask = type === 'Yıllık İzin' && calcLeaveEntry(start, returnDate, getUserById(userId)).halfDays.length > 0;
  if (ask && !answer) {
    updateLeavePreview();
    document.getElementById('lv-half-box').scrollIntoView({ block: 'center', behavior: 'smooth' });
    showToast('Yarım gün izinden düşülsün mü? Evet veya Hayır seçin');
    return;
  }
  lastFormDate = start;
  storeRecord('leaves', 'lv', { userId, start, returnDate, type, status, note, halfDay: ask ? answer === 'evet' : undefined }, 'İzin kaydedildi');
}

function deleteLeave(id) { deleteRecord('leaves', id, 'İzin silindi'); }

// ----------------------------------------------------------------------------
// TAB 6: AYARLAR & PERSONEL YÖNETİMİ
// ----------------------------------------------------------------------------
function renderSettings(user, payroll) {
  const g = settingsOf();
  const year = curYear();
  const overlaps = Object.entries(holidaysOf(year)).filter(([, h]) => h.kind === 'ikisi').map(([iso]) => fmtDateTR(iso));
  const rel = window.RELIGIOUS_HOLIDAYS[year];
  const span = (first, days) => { const [m, d] = first.split('-').map(Number); const e = new Date(year, m - 1, d + days - 1); return `${d}${e.getMonth() === m - 1 ? '' : ' ' + MONTHS_TR[m - 1]}–${e.getDate()} ${MONTHS_TR[e.getMonth()]}`; };
  const ex = payroll.ex;

  const staffSummary = userViews().map(u => {
    const p = computeUserPayroll(u);
    const remMins = Math.max(0, g.annualOTLimit * 60 - p.totals.rawOTMins);
    return `
      <tr class="border-t border-slate-100">
        <td class="py-1.5 font-bold text-slate-800">${esc(u.name)}</td>
        <td class="py-1.5 text-slate-500">${u.workType === 'Aylık Maaş' ? 'Aylık' : 'Saatlik'}</td>
        <td class="py-1.5 text-slate-500">${u.weekHoliday === 'Cumartesi / Pazar' ? 'Cmt/Paz' : u.weekHoliday}</td>
        <td class="py-1.5 text-center font-bold text-primary">${fmtHHMM(p.totals.rawOTMins)}</td>
        <td class="py-1.5 text-center text-slate-600">${fmtHHMM(p.totals.eqOTMins)}</td>
        <td class="py-1.5 text-center font-semibold text-emerald-700">${fmtHHMM(remMins)}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="grid lg:grid-cols-2 gap-3.5 lg:gap-4 items-start">
    <div class="space-y-3.5 lg:space-y-4 min-w-0">
    <!-- Personel Yönetimi Özeti -->
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 space-y-2.5">
      <div class="flex items-center justify-between">
        <h2 class="text-xs font-extrabold text-primary uppercase">Personel Yönetimi (${state.users.length})</h2>
        <button data-click="openUserModal()" class="px-2.5 py-1 rounded-lg bg-primary text-white text-[10.5px] font-bold">Yönet / + Ekle</button>
      </div>
      <button data-click="openSetup()" class="w-full py-2 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold">Kurulum Sihirbazını Aç</button>
      <div class="overflow-x-auto">
        <table class="w-full text-[10px]">
          <thead>
            <tr class="text-slate-400 text-left">
              <th class="pb-1">Ad Soyad</th><th class="pb-1">Tip</th><th class="pb-1">H.Tatili</th><th class="pb-1 text-center">Mesai</th><th class="pb-1 text-center">Eşdeğer</th><th class="pb-1 text-center">Kalan</th>
            </tr>
          </thead>
          <tbody>${staffSummary}</tbody>
        </table>
      </div>
    </div>

    <!-- Yasal Parametreler -->
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 space-y-2.5">
      <h2 class="text-xs font-extrabold text-primary uppercase">${year} Yasal Parametreler</h2>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="text-[10px] font-semibold text-slate-500 block mb-0.5">Brüt Asgari Ücret (₺)</label>
          <input type="number" value="${g.minWageGross}" data-change="updateGen('minWageGross', Number(this.value))" class="w-full px-2.5 py-1.5 rounded-xl border border-sky-300 bg-sky-50/50 text-xs font-extrabold" />
        </div>
        <div class="bg-slate-50 p-2 rounded-xl text-[10px] text-slate-600 flex flex-col justify-center">
          <div>Net Asgari: <strong>${fmtTRY(ex.netMinWage)}</strong></div>
          <div>SGK Tavanı: <strong>${fmtTRY(ex.sgkTavan)}</strong></div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div><label class="text-[9.5px] text-slate-500 block">1. Dilim (%15)</label><input type="number" value="${g.brackets[0]}" data-change="updateBracket(0, this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold" /></div>
        <div><label class="text-[9.5px] text-slate-500 block">2. Dilim (%20)</label><input type="number" value="${g.brackets[1]}" data-change="updateBracket(1, this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold" /></div>
        <div><label class="text-[9.5px] text-slate-500 block">3. Dilim (%27)</label><input type="number" value="${g.brackets[2]}" data-change="updateBracket(2, this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold" /></div>
        <div><label class="text-[9.5px] text-slate-500 block">4. Dilim (%35)</label><input type="number" value="${g.brackets[3]}" data-change="updateBracket(3, this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold" /></div>
      </div>
      ${g.legalCustom
        ? `<div class="flex items-center justify-between gap-2 text-[10px] text-slate-500"><span>${year} değerlerini siz değiştirdiniz.</span><button data-click="resetLegal()" class="font-bold text-primary">Varsayılana dön</button></div>`
        : g.legal.estimated ? `<p class="text-[10px] text-amber-800 bg-amber-50 border border-amber-100 rounded-lg p-2">${g.legal.from !== year
          ? `${year} yılının yasal değerleri henüz tanımlı değil. Hesaplarda <strong>${g.legal.from}</strong> değerleri kullanılıyor.`
          : `${year} vergi dilimleri <strong>tahminidir</strong>. Resmî tebliğ yayımlanınca güncellenmelidir.`}</p>` : ''}
    </div>

    ${window.Drive ? Drive.renderCard() : ''}

    </div>
    <div class="space-y-3.5 lg:space-y-4 min-w-0">
    <!-- Katsayılar & Genel Ayarlar -->
    <div class="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-100 space-y-2.5">
      <h2 class="text-xs font-extrabold text-primary uppercase">Katsayılar &amp; Çalışma Kuralları</h2>
      <p class="text-[10px] text-slate-500 leading-relaxed">Katsayı, <strong>maaşa ek olarak</strong> ödenecek saat ücretinin çarpanıdır. İşyerinizin uygulaması farklıysa değiştirin. Burada yaptığınız değişiklik ${year} ve sonraki yıllar için geçerli olur, önceki yılları etkilemez.</p>
      <div class="grid grid-cols-3 gap-2">
        ${[['weekday', 'Hafta İçi'], ['weekend', 'Hafta Tatili'], ['night', 'Gece / Özel'], ['holiday', 'Resmi Tatil'], ['religious', 'Bayram Tatili']].map(([k, l]) => `
          <div><label class="text-[9.5px] text-slate-500 block">${l}</label><input id="mult-${k}" type="number" min="0" step="0.05" value="${g.multipliers[k]}" data-change="updateMult('${k}', this.value)" class="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold" /></div>
        `).join('')}
        <button data-click="resetMults()" class="self-end py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">Yasal Varsayılan</button>
      </div>
      <p class="text-[10px] text-slate-500 leading-relaxed"><strong>Resmi tatil:</strong> Yılbaşı, 23 Nisan, 1 Mayıs, 19 Mayıs, 15 Temmuz, 30 Ağustos, 28–29 Ekim. <strong>Bayram tatili:</strong> Ramazan ve Kurban Bayramı (arifeler dahil). ${rel ? `${year}: Ramazan ${span(rel.ramazan, 3)}, Kurban ${span(rel.kurban, 4)}${rel.tahmini ? ' <strong>(tahmini)</strong>' : ''}.` : `<strong>${year} dini bayram tarihleri tanımlı değil</strong>, o günlerde tür olarak "Bayram Tatili" seçin.`}${overlaps.length ? ` ${overlaps.join(', ')} hem resmi tatil hem bayrama denk gelir, yüksek katsayı uygulanır.` : ''}</p>
      <label class="flex items-center justify-between gap-3">
        <span class="text-xs font-semibold text-slate-700">Resmi/bayram tatilinde az çalışılsa da tam gün say <span class="block text-[10px] font-normal text-slate-500">Günlük süreyi aşan kısım fazla mesai sayılır.</span></span>
        <input type="checkbox" ${g.holidayFullDay ? 'checked' : ''} data-change="updateGen('holidayFullDay', this.checked)" class="w-4 h-4 shrink-0" />
      </label>
      <div class="grid grid-cols-3 gap-2">
        <div><label class="text-[9.5px] text-slate-500 block">Sabit Saat</label><input type="number" value="${g.fixedMonthlyHours}" data-change="updateGen('fixedMonthlyHours', Number(this.value))" class="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold" /></div>
        <div><label class="text-[9.5px] text-slate-500 block">Günlük Saat</label><input type="number" step="0.5" value="${g.dailyHours}" data-change="updateGen('dailyHours', Number(this.value))" class="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold" /></div>
        <div><label class="text-[9.5px] text-slate-500 block">Mesai Sınırı</label><input type="number" value="${g.annualOTLimit}" data-change="updateGen('annualOTLimit', Number(this.value))" class="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold" /></div>
      </div>
      <div class="flex items-center justify-between pt-1">
        <span class="text-xs font-semibold text-slate-700">Yıllık İzinde Hafta Tatili Düşülsün mü?</span>
        <input type="checkbox" ${g.excludeWeekHolidayInLeave ? 'checked' : ''} data-change="updateGen('excludeWeekHolidayInLeave', this.checked)" class="w-4 h-4 shrink-0" />
      </div>
      <label class="flex items-center justify-between gap-3">
        <span class="text-xs font-semibold text-slate-700">Ücretsiz izinde hafta ve resmi tatiller de maaştan düşülsün mü?</span>
        <input type="checkbox" ${g.unpaidIncludesWeekHoliday ? 'checked' : ''} data-change="updateGen('unpaidIncludesWeekHoliday', this.checked)" class="w-4 h-4 shrink-0" />
      </label>
    </div>

    <!-- Yedekleme & Sıfırlama -->
    <div class="grid grid-cols-3 gap-2">
      <button data-click="exportJSONBackup()" class="py-2.5 rounded-xl bg-primary text-white text-[11px] font-bold">JSON Yedek</button>
      <button data-click="openRestorePicker()" class="py-2.5 rounded-xl bg-slate-200 text-slate-800 text-[11px] font-bold">Geri Yükle</button>
      <button data-click="confirmResetDefault()" class="py-2.5 rounded-xl bg-red-50 text-red-600 border border-red-200 text-[11px] font-bold">Sıfırla</button>
    </div>
    ${renderBackupCard()}
    ${hasPrev() ? `<button data-click="restorePrev()" class="w-full py-2 rounded-xl bg-white border border-slate-200 text-slate-600 text-[11px] font-bold">Son değişiklikten önceki veriye dön</button>` : ''}
    </div>
    </div>
  `;
}

function updateGen(key, val) {
  if (typeof val === 'number' && !(val > 0)) { showToast('Sıfırdan büyük bir değer girin'); renderAll(); return; }
  setSetting(key, val); saveState(); renderAll(); showToast('Parametre güncellendi');
}
function updateBracket(i, val) {
  const b = settingsOf().brackets;
  b[i] = Number(val) || 0;
  if (!b.every((x, k) => x > (k ? b[k - 1] : 0))) { showToast('Dilimler küçükten büyüğe sıralı olmalı'); renderAll(); return; }
  setSetting('brackets', b); saveState(); renderAll(); showToast('Vergi dilimi güncellendi');
}
function resetLegal() {
  const own = state.settings[curYear()];
  if (own) LEGAL_KEYS.forEach(k => delete own[k]);
  saveState(); renderAll(); showToast('Varsayılan yasal değerler yüklendi');
}
function updateMult(k, val) {
  const n = val === '' ? NaN : Number(val);
  if (!(n >= 0 && n <= 20)) { showToast('Katsayı 0–20 arasında olmalı'); renderAll(); return; }
  setSetting('multipliers', { ...settingsOf().multipliers, [k]: n }); saveState(); renderAll(); showToast('Katsayı güncellendi');
}
function resetMults() {
  setSetting('multipliers', { ...LEGAL_MULTIPLIERS }); setSetting('holidayFullDay', true); saveState(); renderAll(); showToast('Yasal varsayılan katsayılar yüklendi');
}

// ----------------------------------------------------------------------------
// PERSONEL MODAL (EKLE / DÜZENLE / SEÇ / SİL)
// ----------------------------------------------------------------------------
function openUserModal() {
  editingUserId = null;
  renderUserModal();
  const m = document.getElementById('user-modal');
  m.classList.remove('hidden');
  m.classList.add('flex');
}

function closeUserModal() {
  const m = document.getElementById('user-modal');
  m.classList.add('hidden');
  m.classList.remove('flex');
}

function startEditUser(id) {
  editingUserId = id;
  renderUserModal();
}

function renderUserModal() {
  const body = document.getElementById('user-modal-body');

  if (editingUserId !== null) {
    const isNew = editingUserId === 'new';
    const u = isNew ? {
      name: '', dept: '', workType: 'Aylık Maaş', agreementType: 'Net', baseWage: 90000,
      normalHoursMode: 'Sabit (225)', otMethod: 'Direkt Net', status: 'Normal',
      weekHoliday: 'Cumartesi / Pazar', bes: false, annualLeave: 14, carriedLeave: 0, carriedAuto: true
    } : getUserById(editingUserId);

    body.innerHTML = `
      <div class="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-2.5">
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-extrabold text-primary">${isNew ? 'Yeni Personel Ekle' : 'Personel Düzenle'} • ${curYear()}</h3>
          <button data-click="startEditUser(null)" class="text-[11px] font-bold text-slate-500">← Listeye Dön</button>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div><label class="text-[10px] text-slate-500 block">Ad Soyad *</label><input id="eu-name" type="text" value="${esc(u.name)}" maxlength="80" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold" /></div>
          <div><label class="text-[10px] text-slate-500 block">Bölüm / Görev</label><input id="eu-dept" type="text" value="${esc(u.dept)}" maxlength="80" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs" /></div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div><label class="text-[10px] text-slate-500 block">Çalışma Şekli</label>
            <select id="eu-work" class="w-full px-2 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
              <option ${u.workType === 'Aylık Maaş' ? 'selected' : ''}>Aylık Maaş</option>
              <option ${u.workType === 'Saatlik Ücret' ? 'selected' : ''}>Saatlik Ücret</option>
            </select>
          </div>
          <div><label class="text-[10px] text-slate-500 block">Anlaşma Türü</label>
            <select id="eu-agr" class="w-full px-2 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
              <option ${u.agreementType === 'Net' ? 'selected' : ''}>Net</option>
              <option ${u.agreementType === 'Brüt' ? 'selected' : ''}>Brüt</option>
            </select>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div><label class="text-[10px] text-slate-500 block">Baz Ücret (₺)</label><input id="eu-wage" type="number" step="0.01" value="${u.baseWage}" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold" /></div>
          <div><label class="text-[10px] text-slate-500 block">Normal Saat Hesabı</label>
            <select id="eu-hmode" class="w-full px-2 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
              <option ${u.normalHoursMode === 'Sabit (225)' ? 'selected' : ''}>Sabit (225)</option>
              <option ${u.normalHoursMode === 'Takvim Günü (28/30/31)' ? 'selected' : ''}>Takvim Günü (28/30/31)</option>
            </select>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div><label class="text-[10px] text-slate-500 block">Mesai Yöntemi</label>
            <select id="eu-otm" class="w-full px-2 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
              <option ${u.otMethod === 'Direkt Net' ? 'selected' : ''}>Direkt Net</option>
              <option ${u.otMethod === 'Yasal Bordro' ? 'selected' : ''}>Yasal Bordro</option>
            </select>
          </div>
          <div><label class="text-[10px] text-slate-500 block">Hafta Tatili</label>
            <select id="eu-whol" class="w-full px-2 py-1.5 rounded-xl border border-amber-300 bg-amber-50/70 text-xs font-bold">
              ${WEEK_HOLIDAY_OPTIONS.map(o => `<option ${u.weekHoliday === o ? 'selected' : ''}>${o}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="grid grid-cols-4 gap-2">
          <div><label class="text-[9.5px] text-slate-500 block">Statü</label>
            <select id="eu-stat" class="w-full px-1.5 py-1.5 rounded-xl border border-slate-200 text-[11px] font-semibold bg-white">
              <option ${u.status === 'Normal' ? 'selected' : ''}>Normal</option>
              <option ${u.status === 'Emekli' ? 'selected' : ''}>Emekli</option>
            </select>
          </div>
          <div><label class="text-[9.5px] text-slate-500 block">BES</label>
            <select id="eu-bes" class="w-full px-1.5 py-1.5 rounded-xl border border-slate-200 text-[11px] font-semibold bg-white">
              <option value="false" ${!u.bes ? 'selected' : ''}>Hayır</option>
              <option value="true" ${u.bes ? 'selected' : ''}>Evet</option>
            </select>
          </div>
          <div><label class="text-[9.5px] text-slate-500 block">İzin Hakkı</label><input id="eu-lv" type="number" value="${u.annualLeave}" class="w-full px-2 py-1.5 rounded-xl border border-slate-200 text-xs font-bold" /></div>
          <div><label class="text-[9.5px] text-slate-500 block">Devreden</label><input id="eu-clv" type="number" step="0.5" placeholder="Oto: ${fmtNum(u.carriedLeave, 1)}" value="${u.carriedAuto ? '' : u.carriedLeave}" class="w-full px-2 py-1.5 rounded-xl border border-slate-200 text-xs font-bold" /></div>
        </div>
        <div><label for="eu-hire" class="text-[10px] text-slate-500 block">İşe Giriş Tarihi (tazminat hesabı için)</label><input id="eu-hire" type="date" value="${isNew ? '' : u.raw.hireDate || ''}" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold" /></div>
        <p class="text-[10px] text-slate-500 leading-relaxed">Ad, bölüm ve işe giriş tarihi dışındaki bilgiler <strong>${curYear()}</strong> yılı içindir. Sonraki yıllara otomatik geçer, önceki yılları değiştirmez. Devreden boş bırakılırsa önceki yıldan kalan izin kullanılır.</p>
        <button data-click="saveUserForm('${editingUserId}')" class="w-full py-2.5 rounded-xl bg-primary text-white text-xs font-bold">Kaydet</button>
      </div>
    `;
    return;
  }

  const cards = userViews().map(u => {
    const isAct = u.id === state.activeUserId;
    return `
      <div class="p-3 rounded-2xl border ${isAct ? 'border-primary bg-primary-soft' : 'border-slate-200 bg-white'} flex items-center justify-between gap-2">
        <button data-click="selectUser('${u.id}')" class="flex items-center gap-2.5 flex-1 text-left min-w-0">
          <div class="w-9 h-9 rounded-full ${isAct ? 'bg-primary text-white' : 'bg-slate-200 text-slate-700'} font-extrabold text-xs flex items-center justify-center shrink-0">${esc(getInitials(u.name))}</div>
          <div class="min-w-0">
            <div class="text-xs font-extrabold text-slate-900 truncate">${esc(u.name)} ${isAct ? '✓' : ''}</div>
            <div class="text-[10px] text-slate-500 truncate">${u.workType} • ${u.agreementType} ${fmtNum(u.baseWage, 2)} ₺ • ${u.weekHoliday}</div>
          </div>
        </button>
        <div class="flex items-center gap-1 shrink-0">
          <button data-click="startEditUser('${u.id}')" class="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">Düzenle</button>
          ${state.users.length > 1 ? `<button data-click="confirmDelUser('${u.id}')" class="px-2 py-1 rounded-lg text-red-500 text-[10px] font-bold">Sil</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  body.innerHTML = `
    <div class="flex items-center justify-between">
      <span class="text-[11px] font-extrabold uppercase text-slate-500">Kayıtlı Personeller</span>
      <button data-click="startEditUser('new')" class="px-3 py-1.5 rounded-xl bg-primary text-white text-[11px] font-bold">+ Yeni Personel Ekle</button>
    </div>
    <div class="space-y-2">${cards}</div>
  `;
}

function selectUser(id) {
  state.activeUserId = id;
  editing = null;
  openMonthIdx = null;
  saveState();
  closeUserModal();
  renderAll();
  showToast(`${getActiveUser().name} seçildi`);
}

function saveUserForm(targetId) {
  const name = document.getElementById('eu-name').value.trim();
  if (!name) { showToast('Ad Soyad zorunludur'); return; }
  const dept = document.getElementById('eu-dept').value.trim() || 'Genel';
  const hire = document.getElementById('eu-hire').value;
  if (hire && !validHire(hire)) { showToast('İşe giriş tarihi geçersiz'); return; }
  const clv = document.getElementById('eu-clv').value;
  const payload = {
    workType: document.getElementById('eu-work').value,
    agreementType: document.getElementById('eu-agr').value,
    baseWage: toNum(document.getElementById('eu-wage').value),
    normalHoursMode: document.getElementById('eu-hmode').value,
    otMethod: document.getElementById('eu-otm').value,
    weekHoliday: document.getElementById('eu-whol').value,
    status: document.getElementById('eu-stat').value,
    bes: document.getElementById('eu-bes').value === 'true',
    annualLeave: toNum(document.getElementById('eu-lv').value, 0, 0, 366),
    carriedLeave: clv === '' ? null : toNum(clv, 0, -366, 1000)
  };

  if (targetId === 'new') {
    const id = newId('p');
    state.users.push({ id, name, dept, ...(hire ? { hireDate: hire } : {}), years: { [curYear()]: { ...payload, monthOverrides: createEmptyOverrides() } } });
    state.activeUserId = id;
    showToast(`${name} eklendi`);
  } else {
    const u = state.users.find(x => x.id === targetId);
    if (u) {
      u.name = name; u.dept = dept;
      if (hire) u.hireDate = hire; else delete u.hireDate;
      // Yalnızca ad değiştiyse yeni yıl kaydı açma, devralma sürsün
      const now = userView(u);
      if (now.carriedAuto) now.carriedLeave = null;
      if (Object.keys(payload).some(k => payload[k] !== now[k])) Object.assign(editableTerms(u), payload);
    }
    showToast(`${name} güncellendi`);
  }

  editingUserId = null;
  saveState();
  renderUserModal();
  renderAll();
}

function confirmDelUser(id) {
  const u = getUserById(id);
  openConfirmModal('Personeli Sil', `${u.name} ve tüm kayıtları silinecek. Emin misiniz?`, () => {
    state.users = state.users.filter(x => x.id !== id);
    state.overtimes = state.overtimes.filter(x => x.userId !== id);
    state.extras = state.extras.filter(x => x.userId !== id);
    state.absences = state.absences.filter(x => x.userId !== id);
    state.leaves = state.leaves.filter(x => x.userId !== id);
    if (state.activeUserId === id) state.activeUserId = state.users[0].id;
    saveState();
    renderUserModal();
    renderAll();
    showToast('Personel silindi');
  });
}

// ============================================================================
// YEDEKLEME (JSON) & SIFIRLAMA
// ============================================================================
function exportJSONBackup() {
  const blob = new Blob([JSON.stringify({ ...getData(), exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Maas_Mesai_Yedek_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  showToast('JSON yedek indirildi');
}

// Dosyadaki personeli mevcut verilere ekler. Aynı kişi varsa yalnızca onun kayıtları yenilenir, diğerlerine dokunulmaz.
function mergeBackup(parsed) {
  const file = normalizeState(parsed);
  const cur = JSON.parse(JSON.stringify(getData()));
  const key = n => n.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');
  const target = new Map(); // dosyadaki kişi -> mevcut kişi
  const taken = new Set();
  const match = test => file.users.forEach(u => {
    if (target.has(u.id)) return;
    const hit = cur.users.find(c => !taken.has(c.id) && test(u, c));
    if (hit) { target.set(u.id, hit); taken.add(hit.id); }
  });
  match((u, c) => u.id === c.id && key(u.name) === key(c.name));
  match((u, c) => key(u.name) === key(c.name));
  // Adı değişmiş kişi. p1 / p2 her cihazda aynı olduğu için kişiyi tanıtmaz
  match((u, c) => u.id === c.id && !/^p\d+$/.test(u.id));

  const full = !!parsed.exportedAt && cur.users.every(c => taken.has(c.id)); // herkesi içeren uygulama yedeği
  const idOf = new Map();
  const updated = [], added = [];
  file.users.forEach(u => {
    const old = target.get(u.id);
    if (old) {
      idOf.set(u.id, old.id);
      updated.push(u.name);
      // Dosyada ücret yoksa girilmiş ücret ve çalışma koşulları korunur
      const noWage = Object.values(u.years).every(t => !t.baseWage && t.monthOverrides.every(o => !o.baseOverride));
      if (!noWage) Object.assign(old, { name: u.name, dept: u.dept, years: u.years }, u.hireDate ? { hireDate: u.hireDate } : {});
    } else {
      const id = cur.users.some(c => c.id === u.id) ? newId('p') : u.id;
      idOf.set(u.id, id);
      added.push(u.name);
      cur.users.push({ ...u, id });
    }
  });
  const next = { ...cur, settings: full ? file.settings : cur.settings };
  ['overtimes', 'extras', 'absences', 'leaves'].forEach(k => {
    next[k] = [...cur[k].filter(x => !taken.has(x.userId)), ...file[k].map(x => ({ ...x, userId: idOf.get(x.userId) }))];
  });
  if (parsed.activeYear) next.activeYear = file.activeYear;
  const others = cur.users.filter(c => !taken.has(c.id) && ![...idOf.values()].includes(c.id)).map(c => c.name);
  return { next, updated, added, others, showId: idOf.get(file.activeUserId) };
}

function handleJSONRestore(ev) {
  const file = ev.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    let parsed, plan;
    try { parsed = JSON.parse(reader.result); plan = mergeBackup(parsed); }
    catch (e) { showToast('Yedek dosyası geçersiz. Mevcut veriler korundu.'); return; }
    const drive = window.Drive && Drive.isLinked() ? ' Değişiklik Google Drive\'a da yazılacak.' : '';
    // Hiç kayıt girilmemişse örnek personelin yerine geçer
    const fresh = !!window.Setup?.untouched();
    const msg = fresh ? `Dosyada ${parsed.users.length} personel var.` : [
      plan.added.length ? `Eklenecek: ${plan.added.join(', ')}.` : '',
      plan.updated.length ? `Kayıtları dosyadakilerle değişecek: ${plan.updated.join(', ')}.` : '',
      plan.others.length ? `Dokunulmayacak: ${plan.others.join(', ')}.` : ''
    ].filter(Boolean).join(' ');
    openConfirmModal('Dosyadan Yükle', `${msg}${drive} Emin misiniz?`, () => {
      if (fresh) replaceData(parsed);
      else {
        // Dosya seçildikten sonra veri değişmiş olabilir (Drive eşitlemesi), birleştirme yeniden yapılır
        const now = mergeBackup(parsed);
        replaceData(now.next);
        selectUser(now.showId);
      }
      showToast('Dosya yüklendi');
    }, 'Yükle', false);
  };
  reader.readAsText(file);
  ev.target.value = '';
}

function confirmResetDefault() {
  openConfirmModal('Varsayılana Sıfırla', `Bütün yıllardaki personel ve kayıtlar silinecek (önce Yedek Geçmişi'ne kopyası alınır)${window.Drive && Drive.isLinked() ? ', bu değişiklik Google Drive\'a da yazılacak' : ''}. Emin misiniz?`, () => {
    replaceData(getDefaultState());
    showToast('Varsayılan veriler yüklendi');
  });
}

// ============================================================================
// DÜĞMELER
// Sayfada satır içi kod yoktur (güvenlik politikası engeller). data-click / data-change içindeki
// ifade çalıştırılmaz, yalnızca aşağıdaki listede adı geçen işlev basit değerlerle çağrılır.
// ============================================================================
function setStats(k, v) { Stats.set(k, v); }
function setExit(k, v) { ExitCalc.set(k, v); }
function openSetup() { window.Setup?.open(); }
function openRestorePicker() { document.getElementById('json-restore-input').click(); }

const ACTIONS = {
  setStats, setExit, setHireDate: v => setHireDate(v), toggleTip: id => toggleTip(id),
  addAbsence, addExtra, addLeave, addOvertime, applyRaiseForward, cancelEdit, editRecord,
  closeConfirmModal, closeUserModal, confirmDelUser, confirmResetDefault, deleteAbsence,
  deleteExtra, deleteLeave, deleteOvertime, exportJSONBackup, exportPayrollCSV,
  handleJSONRestore, openRestorePicker, openSetup, openUserModal, resetLegal, resetMults,
  restoreLocalBackup, restorePrev, saveUserForm, selectUser, setActiveTab,
  setActiveYear, setExtrasSub, setLeaveHalf, setOTFilter, startEditUser, toggleHideAmounts,
  toggleMonth, updateBracket, updateGen, updateLeavePreview, updateMonthOv,
  updateMult
};
const DRIVE_ACTIONS = ['choose', 'connect', 'disconnect', 'requestToken', 'restoreBackup', 'showBackups', 'sync'];

function runAction(expr, el, event) {
  const m = /^(Drive\.)?([A-Za-z]+)\((.*)\)$/.exec(expr || '');
  if (!m) return;
  const fn = m[1]
    ? (window.Drive && DRIVE_ACTIONS.includes(m[2]) ? Drive[m[2]] : null)
    : (Object.hasOwn(ACTIONS, m[2]) ? ACTIONS[m[2]] : null);
  if (!fn) return;
  const args = (m[3].match(/'[^']*'|[^,\s]+/g) || []).map(t => {
    if (t[0] === "'") return t.slice(1, -1);
    if (t === 'this.value') return el.value;
    if (t === 'this.checked') return el.checked;
    if (t === 'Number(this.value)') return Number(el.value);
    if (t === 'event') return event;
    if (t === 'true' || t === 'false') return t === 'true';
    if (t === 'null') return null;
    return Number(t);
  });
  fn(...args);
}
document.addEventListener('click', e => {
  const el = e.target.closest?.('[data-click]');
  if (el) runAction(el.dataset.click, el, e);
});
document.addEventListener('change', e => {
  const el = e.target.closest?.('[data-change]');
  if (el) runAction(el.dataset.change, el, e);
});

// Her sayfanın altındaki öneri düğmesi: yalnızca geçerli bir Google Form adresi varsa görünür
function initFeedback() {
  const url = String(window.APP_CONFIG?.FEEDBACK_FORM_URL || '').trim();
  if (!/^https:\/\/(forms\.gle|docs\.google\.com\/forms)\/[\w\-./?=&]+$/.test(url)) return;
  const a = document.getElementById('feedback-link');
  a.href = url;
  a.classList.replace('hidden', 'block');
}

window.addEventListener('DOMContentLoaded', () => {
  initFeedback();
  renderAll();
  window.Setup?.init();
  if (window.Drive) Drive.init();
});

// Uygulama başka bir sekmede de açıksa iki sekme birbirinin üzerine yazmasın
window.addEventListener('storage', e => {
  if (e.key !== STORAGE_KEY || !e.newValue) return;
  const { activeTab, activeUserId, activeYear, hideAmounts } = state;
  state = loadState();
  state.activeTab = activeTab;
  state.activeYear = activeYear;
  state.hideAmounts = hideAmounts;
  if (state.users.some(u => u.id === activeUserId)) state.activeUserId = activeUserId;
  lastDataJSON = JSON.stringify(getData());
  if (window.Drive) Drive.reloadMeta();
  renderAll();
});
