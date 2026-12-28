<p align="center"><img src="logo.svg" width="96" alt="Maaş &amp; Mesai Takip logosu"></p>

# Maaş & Mesai Takip

Maaş, fazla mesai, ek ödeme, kesinti ve yıllık izin takibi için ücretsiz web uygulaması (Türkiye).

**Uygulamayı aç:** https://salihcans.github.io/maas-mesai-takip/

![Uygulamanın ekran görüntüsü](onizleme.png)

## Telefona ekleme
- **iPhone:** Safari'de siteyi açın → Paylaş → Ana Ekrana Ekle
- **Android:** Chrome'da siteyi açın → ⋮ → Ana ekrana ekle

## Kullanma kılavuzu
Resimli anlatım ve telefon için QR kod: [Kullanma Kılavuzu](https://salihcans.github.io/maas-mesai-takip/kilavuz.html)

## Özellikler
- Kıdem, ihbar tazminatı ve işsizlik maaşı hesabı
- En çok kazanılan aylar ve yıllar istatistiği
- Açıklamalı ilk kurulum sihirbazı
- Girilen kayıtları düzenleme, silme ve geri alma
- Yıl seçimi: her yılın kendi asgari ücreti, vergi dilimleri, tatilleri ve kayıtları
- Netten brüte ve brütten nete 12 aylık bordro
- Hafta içi, hafta tatili, resmi tatil, bayram tatili ve gece mesaisi için ayrı katsayılar
- Ek ödeme, kesinti, devamsızlık, ücretsiz izin ve yıllık izin takibi
- Telefon, tablet ve bilgisayarda tam sayfa görünüm
- Özet ekranında tutarları yıldızlayan gizli mod
- Birden fazla personel, CSV (Excel) çıktısı, JSON yedek
- İsteğe bağlı Google Drive eşitlemesi
- Otomatik yedek geçmişi (cihazda ve Drive'da) ve silineni geri alma

## Gizlilik
Sunucu yoktur. Kayıtlar cihazınızda ve isterseniz kendi Google Drive'ınızda kalır. Ayrıntılar: [Gizlilik Politikası](https://salihcans.github.io/maas-mesai-takip/gizlilik.html)

> Sonuçlar bilgilendirme amaçlıdır, resmî bordro veya hukuki/mali danışmanlık yerine geçmez.

## Hesaplama varsayımları
- Mesai katsayısı, maaşa **ek olarak** ödenecek saat ücretinin çarpanıdır. Varsayılanlar: hafta içi 1,5; hafta tatili 1,5; resmi tatil 1; bayram tatili 1; gece/özel 1,25. Hepsi Ayarlar'dan değiştirilebilir.
- Resmi/bayram tatilinde az çalışılsa da tam gün (arifede yarım gün) sayılır, günlük süreyi aşan kısım fazla mesai katsayısıyla hesaplanır. Ayarlar'dan kapatılabilir.
- Yıllık izne yarım gün tatil (arife, 28 Ekim) denk gelirse yarım günün izinden düşülüp düşülmeyeceği kayıt sırasında sorulur. Önceden girilmiş kayıtlarda düşülür.
- Ücretsiz izinde varsayılan olarak yalnızca iş günleri maaştan düşülür. Ayın tamamı izinliyse ücret sıfırlanır.
- 2027 vergi dilimleri ve 2029–2030 bayram tarihleri tahminidir. Yasal değeri tanımlı olmayan yıllarda son bilinen yılın değerleri uyarıyla kullanılır.
- Ayarlar ve çalışma koşulları değiştirildiği yıldan itibaren geçerlidir. Yeni yıla son ücret ve kalan izin devreder.

## Yeni yıl nasıl eklenir?
`yillar.js` dosyasında `YEAR_PARAMS` içine yeni yılın brüt asgari ücretini, ücret vergi dilimlerini ve SGK tavan katsayısını, `RELIGIOUS_HOLIDAYS` içine bayramların ilk günlerini yazın. Kıdem tavanı ocak ve temmuzda değişir, `SEVERANCE_CEILINGS` listesine eklenir. Ulusal tatiller otomatik eklenir.

## Dosyalar
| Dosya | Görevi |
|---|---|
| `index.html` | Sayfa iskeleti |
| `app.js` | Hesaplama motoru ve ekranlar |
| `acilis.js` | Açılış animasyonu ve Yenilikler penceresi (duyuru metni burada) |
| `kurulum.js` | İlk kurulum sihirbazı ve soruların açıklamaları |
| `hesap.js` | İstatistik, tazminat ve işsizlik maaşı sayfaları |
| `drive.js` | Google Drive eşitlemesi |
| `kilavuz.html`, `kilavuz-*` | Kullanma kılavuzu, resimleri ve QR kodu |
| `kaynakca.html` | Kaynakça |
| `yillar.js` | Yıllara göre asgari ücret, vergi dilimleri, bayram tarihleri |
| `config.js` | Google Client ID ve öneri formu bağlantısı |
| `styles.css` | Stil dosyası |
| `logo.svg`, `favicon.svg`, `icon-*.png`, `apple-touch-icon.png` | Logo ve simgeler |
| `manifest.webmanifest` | Telefona ekleme bilgileri |
| `onizleme.png` | Bağlantı paylaşılınca görünen resim |


## Kendi kopyanızda Drive'ı açmak
1. Google Cloud Console'da proje oluşturup **Google Drive API**'yi etkinleştirin.
2. OAuth izin ekranına `https://www.googleapis.com/auth/drive.file` iznini ekleyin.
3. **Web application** türünde Client ID oluşturun ve sitenizin adresini "Authorized JavaScript origins" alanına ekleyin.
4. Client ID'yi `config.js` dosyasına yazın. Client secret gerekmez.

## Lisans ve kullanım izni
Siteyi herkes ücretsiz kullanabilir. Kod için [PolyForm Noncommercial 1.0.0](LICENSE) geçerlidir:

- **Ticari olmayan kullanım:** Lisans metni ve şu satır korunarak serbesttir: `Copyright (c) 2026 salihcans (https://github.com/salihcans/maas-mesai-takip)`. Uygulamanızda da kaynağı görünür biçimde belirtmeniz rica olunur.
- **Ticari kullanım:** Önceden izin gerekir. Uygulamanın altındaki öneri formundan veya [issue açarak](https://github.com/salihcans/maas-mesai-takip/issues) ulaşabilirsiniz.

Kod, stiller, simgeler ve logo bu uygulama için hazırlanmıştır; üçüncü taraf kütüphane veya yazı tipi dağıtılmaz. Yararlanılan mevzuat ve veriler: [Kaynakça](https://salihcans.github.io/maas-mesai-takip/kaynakca.html). Google Drive, Google LLC'nin ticari markasıdır; uygulama Google ile bağlantılı değildir.

## Güvenlik açığı bildirme
Açığı herkese açık issue olarak yazmayın. Deponun **Security → Report a vulnerability** bölümünü kullanın.
