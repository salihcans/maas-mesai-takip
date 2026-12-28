/*
 * Maaş & Mesai Takip — Copyright (c) 2026 salihcans
 * https://github.com/salihcans/maas-mesai-takip
 * PolyForm Noncommercial 1.0.0: kaynak gösterilerek ticari olmayan kullanım serbesttir, ticari kullanım izne tabidir.
 */
// ============================================================================
// YILLARA GÖRE YASAL DEĞERLER: Her yıl güncellenecek tek dosya
// ============================================================================
// minWageGross : aylık brüt asgari ücret (TL)
// brackets     : ÜCRET gelirleri vergi dilimlerinin üst sınırları (TL)
// sgkCeiling   : SGK tavanı, asgari ücretin kaç katı
// tahmini      : true ise uygulama "kesinleşmedi" uyarısı gösterir
// Burada olmayan yıllarda son bilinen yılın değerleri uyarıyla kullanılır.
window.YEAR_PARAMS = {
  2025: { minWageGross: 26005.50, brackets: [158000, 330000, 1200000, 4300000], sgkCeiling: 7.5 },
  2026: { minWageGross: 33030, brackets: [190000, 400000, 1500000, 5300000], sgkCeiling: 9 },
  // 2027 vergi dilimleri %27,83 yeniden değerleme oranına göre tahmindir.
  // Gelir Vergisi Genel Tebliği yayımlanınca dilimleri düzeltip "tahmini: true" kısmını silin.
  2027: { minWageGross: 42966, brackets: [240000, 500000, 1900000, 6700000], sgkCeiling: 9, tahmini: true }
};

// Kıdem tazminatı tavanı (Hazine ve Maliye Bakanlığı genelgeleri). Ocak ve temmuzda değişir.
// Yeni dönem açıklanınca listenin sonuna satır ekleyin; ekleninceye kadar uygulama uyarıyla son tavanı kullanır.
window.SEVERANCE_CEILINGS = [
  { from: '2025-01-01', amount: 46655.43 },
  { from: '2025-07-01', amount: 53919.68 },
  { from: '2026-01-01', amount: 64948.77 },
  { from: '2026-07-01', amount: 73729.87 }
];

// Dini bayramların 1. günü (Ay-Gün). Arifeler ve diğer günler otomatik eklenir.
window.RELIGIOUS_HOLIDAYS = {
  2025: { ramazan: '03-30', kurban: '06-06' },
  2026: { ramazan: '03-20', kurban: '05-27' },
  2027: { ramazan: '03-09', kurban: '05-16' },
  2028: { ramazan: '02-26', kurban: '05-05' },
  2029: { ramazan: '02-14', kurban: '04-24', tahmini: true }, // Diyanet takvimiyle doğrulanmalı
  2030: { ramazan: '02-04', kurban: '04-13', tahmini: true }  // Diyanet takvimiyle doğrulanmalı
};
