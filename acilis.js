// Açılış animasyonu ve "Yenilikler" penceresi. Kayıtlara dokunmaz.
(() => {
  const VERSION = '11';                       // yeni duyuru için bu sayıyı artırın
  const SECONDS = 12;                         // pencerenin kendiliğinden kapanma süresi
  const NEWS = [
    ['Kayıt düzenleme', 'Mesai, ek ödeme, kesinti, devamsızlık ve izin kayıtlarını artık silmeden düzeltebilirsiniz.'],
    ['Kullanma kılavuzu', 'Her sayfa oklu resimlerle anlatılıyor. Sayfanın altındaki düğmeden açılır.'],
    ['Telefon için QR kod', 'Kılavuzdaki kodu telefonunuza okutup uygulamayı ana ekrana ekleyebilirsiniz.']
  ];
  const SEEN_KEY = 'maas_yenilik_goruldu';
  const SPLASH_KEY = 'maas_acilis';
  const read = (st, k) => { try { return window[st].getItem(k); } catch (e) { return null; } };
  const write = (st, k, v) => { try { window[st].setItem(k, v); } catch (e) {} };

  // Animasyon sekme başına bir kez oynar; hareketi azaltmak isteyen cihazlarda oynamaz
  const splash = !read('sessionStorage', SPLASH_KEY) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (splash) document.documentElement.classList.add('acilis');
  write('sessionStorage', SPLASH_KEY, '1');

  let timer = null, lastFocus = null;

  function closeNews() {
    clearInterval(timer);
    write('localStorage', SEEN_KEY, VERSION);
    document.getElementById('news-modal').classList.replace('flex', 'hidden');
    lastFocus?.focus?.({ preventScroll: true });
  }

  function openNews(countdown) {
    const modal = document.getElementById('news-modal');
    const count = document.getElementById('news-count');
    const bar = document.getElementById('news-bar');
    document.getElementById('news-list').replaceChildren(...NEWS.map(([title, text]) => {
      const li = document.createElement('li');
      const b = document.createElement('strong');
      b.textContent = title;
      li.append(b, text);
      return li;
    }));
    lastFocus = document.activeElement;
    modal.classList.replace('hidden', 'flex');
    document.getElementById('news-ok').focus({ preventScroll: true });
    clearInterval(timer);
    count.parentElement.classList.toggle('hidden', !countdown);
    if (!countdown) return;
    let left = SECONDS;
    const show = () => { count.textContent = `${left} saniye sonra kapanacak`; bar.style.width = `${left / SECONDS * 100}%`; };
    show();
    timer = setInterval(() => {
      if (document.hidden) return; // başka sekmedeyken süre işlemez
      left -= 1;
      if (left <= 0) closeNews(); else show();
    }, 1000);
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('news-ok').addEventListener('click', closeNews);
    document.getElementById('news-open').addEventListener('click', () => openNews(false));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && document.getElementById('news-modal').classList.contains('flex')) closeNews();
    });
    let done = false;
    const start = () => {
      if (done) return;
      done = true;
      document.documentElement.classList.remove('acilis');
      if (read('localStorage', SEEN_KEY) !== VERSION) openNews(true);
    };
    if (!splash) { start(); return; }
    document.getElementById('splash').addEventListener('animationend', e => { if (e.target.id === 'splash') start(); });
    setTimeout(start, 3000);
  });
})();
