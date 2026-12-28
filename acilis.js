// Açılış animasyonu ve "Yenilikler" penceresi. Kayıtlara dokunmaz.
(() => {
  const VERSION = '15';                       // yeni duyuru için bu sayıyı artırın
  const SECONDS = 15;                         // pencerenin kendiliğinden kapanma süresi
  const NEWS = [
    ['Tazminat ve işsizlik maaşı', 'Kıdem, ihbar tazminatı ve işsizlik maaşınızı mevcut maaş bilgilerinizle hesaplayın. Özet sayfasında.'],
    ['İstatistik', 'En çok kazandığınız aylar ve yıllar, en çok mesai yaptığınız dönemler.'],
    ['Kurulum sihirbazı', 'Bilgilerinizi soru soru, açıklamalarıyla girebilirsiniz. Ayarlar sayfasından açılır.'],
    ['Yarım gün izin sorusu', 'İzninize arife veya 28 Ekim denk gelirse yarım günün yıllık izinden düşülüp düşülmeyeceği sorulur.']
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
      if (document.readyState === 'loading') { setTimeout(start, 50); return; }
      if (done) return;
      done = true;
      document.documentElement.classList.remove('acilis');
      // Uygulamayı ilk kez kuran kişiye yenilik anlatmaya gerek yok
      if (window.Setup?.isOpen()) { write('localStorage', SEEN_KEY, VERSION); return; }
      if (read('localStorage', SEEN_KEY) !== VERSION) openNews(true);
    };
    if (!splash) { setTimeout(start, 0); return; }
    document.getElementById('splash').addEventListener('animationend', e => { if (e.target.id === 'splash') start(); });
    setTimeout(start, 3000);
  });
})();
