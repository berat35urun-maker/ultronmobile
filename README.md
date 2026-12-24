# KOR — çevrimdışı Türkçe mobil yapay zekâ asistanı

Android ve iOS için, dil modeli, ses tanıma ve konuşma sentezi **telefonun içinde** çalışan bir asistan. Ücretli API, hesap ya da sunucu yoktur. Modeller ilk kurulumda bir kez indirilir; sonrasında temel özellikler internet gerektirmez.

> **Ad ve kimlik.** Proje "ULTRON benzeri" bir asistan isteğiyle başladı. Marka, film görseli ve oyuncu sesi kullanmamak için uygulamanın adı **KOR**, simgesi ve sesi özgündür. Adı değiştirmek için `app.json` (`name`, `scheme`, paket kimlikleri) ve `src/core/persona.ts` (`ASSISTANT_NAME`) yeterlidir.

## Durum özeti

| Özellik | Masaüstünde doğrulanan | Android cihaz | iOS cihaz |
|---|---|---|---|
| TypeScript, lint, 76 birim/entegrasyon testi | ✅ | – | – |
| Android sürüm APK'sı (arm64) | ✅ derlendi (95 MB, imza ve 16 KB hizalama denetlendi); x86_64 derlenmedi | ⬜ kurulup çalıştırılmadı | – |
| iOS derlemesi | yalnızca JS paketi ve proje üretimi ✅ | – | ⬜ **hiç derlenmedi** (macOS/Xcode yoktu) |
| Planlayıcı ve kişilik, gerçek Qwen 3 `.pte` ile | ✅ (aşağıda) | ⬜ | ⬜ |
| Piper Türkçe sentez ve ses efekti | ✅ | ⬜ | ⬜ |
| Whisper Türkçe tanıma (sentetik ses) | ✅ kısmen: kısa cümlelerde hatalar var | ⬜ | ⬜ |
| SQLite kalıcılığı, silme, arama | ✅ (better-sqlite3 ile) | ⬜ | ⬜ |
| Mikrofon, bildirim, uygulama açma, indirme | ⬜ yalnızca sahte sistemle | ⬜ | ⬜ |
| Uçak modu | ⬜ asistan akışında `fetch` çağrısı olmadığı test edildi | ⬜ | ⬜ |
| Bellek ve ısınma | ⬜ | ⬜ | ⬜ |

⬜ = yapılmadı. Fiziksel cihaz listesi [aşağıda](#fiziksel-cihaz-kontrol-listesi).

## Sürümler

Expo SDK 58 (58.1.5) · React Native 0.88.2 · React 19.3 · `react-native-executorch` 1.0.0 · `react-native-sherpa-onnx` 0.4.4 (sherpa-onnx 1.12.35) · `react-native-worklets` 0.13.3.

En düşük gereksinim: **Android 8 (API 26), arm64** ya da **iOS 17**. Expo Go desteklenmez; development build gerekir.

## Kurulum ve derleme

```bash
npm ci
npm run check            # tür denetimi + lint + testler
```

### Android

JDK 17+, Android SDK 37, build-tools 37.0.0 ve NDK 27.1.12297006 gerekir; `ANDROID_HOME` ayarlı olmalıdır.

```bash
npx expo run:android --device              # development build, bağlı telefonda
npm start                                  # sonraki açılışlarda yalnızca Metro
```

Yerelde bağımsız APK:

```bash
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# android/app/build/outputs/apk/release/app-release.apk
```

Bu APK şablonun hata ayıklama anahtarıyla imzalanır: denemek için uygundur, mağazaya yüklenemez.

EAS ile (`preview` profili APK üretir):

```bash
npx eas-cli@latest login
npx eas-cli@latest init                                       # projeyi kendi hesabınıza bağlar
npx eas-cli@latest build --platform android --profile preview
```

EAS derlemesi hesap gerektirdiği için bu depoda **çalıştırılmadı**.

### iOS

macOS, güncel Xcode ve CocoaPods gerekir. Dil modeli simülatörde XNNPACK ile, gerçek cihazda MLX ile çalışır.

```bash
npx expo prebuild --platform ios --clean
npx expo run:ios --device
```

İmzalama:

1. `app.json` içindeki `ios.bundleIdentifier` değerini size ait benzersiz bir kimlikle değiştirin.
2. `ios/*.xcworkspace` → hedef → **Signing & Capabilities** → takımınızı seçin.
3. `com.apple.developer.kernel.increased-memory-limit` yetkisi büyük modeller için tanımlıdır. Ücretsiz Apple kimliği bu yetkiyi imzalayamazsa `app.json` → `ios.entitlements` satırını kaldırın; 1.7B ve 4B o zaman daha kolay sonlandırılır.
4. Ücretsiz kimlikle kurulan uygulama 7 gün geçerlidir. TestFlight, App Store ve EAS ile cihaz derlemesi **Apple Developer Program** üyeliği ister.

`ios/` ve `android/` klasörleri üretilir, elle düzenlenmez ve depoda tutulmaz. Yerel ayarlar `app.json` ve `modules/device-health` içindedir.

## Modeller

Model dosyaları depoda yoktur. Uygulamadaki **Modeller** ekranı önerilen paketi tek dokunuşla kurar: ilerlemeyi gösterir, durdurulursa kaldığı yerden sürer, her dosyanın boyutunu ve sabitlenmiş SHA-256 değerini doğrular. Tutmayan dosya silinir ve kurulmaz.

| Model | İndirme (Android / iOS) | En az RAM¹ | Lisans | Not |
|---|---|---|---|---|
| Qwen 3 0.6B | 0,5 / 0,9 GB | 3,4 / 5 GB | Apache-2.0 | Komutlar için; sohbette zayıf |
| Qwen 3 1.7B | 1,3 / 1,5 GB | 7 GB | Apache-2.0 | 8 GB'lık telefonlarda önerilen |
| Qwen 3 4B | 2,7 / 2,9 GB | 11 GB | Apache-2.0 | Hiç otomatik seçilmez |
| Whisper Tiny / Base / Small | 183 / 267 / 535 MB | 2,5 / 3,4 / 5,3 GB | Apache-2.0 | Small Türkçede belirgin biçimde iyi |
| FSMN VAD | 2 MB | – | Apache-2.0 | Whisper paketiyle gelir |
| Piper `tr_TR-fettah` | 21 MB | – | veri kümesi CC0 | Sözlük ve espeak-ng fonem verisi arşivin içinde |

¹ İşletim sisteminin bildirdiği değer; "8 GB" telefon genelde ~7,4 GB bildirir. Eşikler cihazda ölçülmedi, temkinli tahmindir. 4B eşiği, kütüphanenin resmî ölçümünde 8 GB'lık iPhone 17'nin bellek baskısıyla sonlanmasına dayanır.

**Güvenli seçim.** Mimari, toplam RAM, boş RAM ve depolama denetlenir. Boş bellek yetmezse ya da yükleme hata verirse indirilmiş daha küçük modele düşülür ve nedeni ekranda söylenir. Uygulama yükleme sırasında işletim sistemi tarafından kapatılırsa sonraki açılışta o model engellenir; Modeller ekranından yeniden açılabilir.

### Lisans uyarısı

- sherpa-onnx, Piper sesleri için **espeak-ng (GPL-3.0)** kullanır. Kişisel kullanım sorun değildir; uygulamayı kapalı kaynak dağıtmak isterseniz bu konuda hukuki görüş alın.
- sherpa paketindeki FFmpeg (LGPL) kullanılmadığı için `plugins/with-local-only.js` ile derleme dışı bırakılır.
- `tr_TR-dfki` sesi CC-BY-NC-SA olduğu için seçilmedi. `fettah`, İngilizce `lessac` sesinden ince ayarla üretilmiştir.
- Metalik ton (`src/core/dsp.ts`) perde düşürme, EQ, kısa rezonans, hafif halka modülasyonu ve yumuşak doyumdan oluşur; hiçbir gerçek kişinin sesini hedeflemez.

### Ağ kullanımı

Ağ yalnızca **indirirken** (Hugging Face, GitHub) kullanılır. Kütüphane telemetrisi kapatılır; kütüphane indirme sırasında Hugging Face'in indirme sayacına küçük bir istek yine de gönderir. Sizin onayınızla açılan tarayıcı, YouTube gibi uygulamalar kendi bağlantılarını kurar.

## Nasıl çalışır

```
src/core/      Saf mantık: planlayıcı, yürütücü, kişilik, bağlam, zaman, DSP (React Native'den bağımsız)
src/services/  Yerel yetenekler: SQLite, indirme, LLM, Whisper, Piper, bildirim, asistan durum makinesi
src/ui, src/app/  Arayüz ve Expo Router ekranları
modules/device-health/  Bellek, ısı, SHA-256 ve yedek dışı bırakma (Kotlin + Swift)
```

- **Görev motoru.** Anahtar kelime kapısı uygun araç yoksa planlamayı atlar. Model önce aracı, sonra o aracın alanlarını JSON şemasına kısıtlı üretir. Kod sonucu yeniden doğrular; alanlar kullanıcının cümlesine dayanmıyorsa reddeder. Tarih hesabını ve uygulama seçimini model değil kod yapar. Geçersiz planda hiçbir şey çalışmaz.
- **Araçlar.** Not oluştur/ara, görev ekle/listele/tamamla, hatırlatıcı kur, izinli uygulama aç (harita, telefon, SMS, e-posta, tarayıcı, WhatsApp, YouTube, Spotify, kendi ayarları). Uygulama açma ve görev tamamlama her seferinde onay ister. Geçici SQLite kilidi en çok iki kez yeniden denenir; başka hata denenmez.
- **Dürüst sonuç.** İşlem özeti model tarafından değil gerçek araç sonuçlarından yazılır. Hatırlatıcı, işletim sisteminin listesinde görülmeden "kuruldu" denmez. "Kurdun mu?" sorusu kayıtlardan yanıtlanır.
- **Kişilik ile yetki ayrıdır.** `persona.ts` yalnızca üslubu belirler. İzin listesi, onay ve doğrulama `tools.ts` ile `executor.ts` içindedir; istem değişse de yetki kazanılmaz.
- **Sabit yanıtlar.** Kimlik sorusu ile güç iddiası modele bırakılmaz; ölçümde 1.7B "yapay zekâ değilim" diyebildi. Yas ve sıkıntıda alaycılık kapanır. Kriz ifadelerinde model devre dışıdır; sabit metin 112'ye yönlendirir ve ileti kaydedilmez.
- **Hafıza.** İlgili not, görev, tercih ve eski konuşmalar en çok ~1100 belirteçlik bütçeyle modele verilir. Kart, TCKN, IBAN, parola ve anahtar kalıpları yazılmadan maskelenir; tanıma her biçimi yakalayamaz. Silinen metin veritabanı dosyasından da temizlenir. Veritabanı **şifreli değildir**, cihazın kendi disk şifrelemesine güvenir.

## Testler ve ölçümler

```bash
npm run typecheck
npm run lint
npm test
npx expo-doctor
```

Gerçek modelle masaüstü değerlendirmesi uygulamanın istemlerini, planlayıcısını ve kütüphanenin JSON kısıtlayıcısını kullanır (Python: `executorch==1.6.0 "tokenizers<1"`; dosya adresleri `react-native-executorch` içindeki `models.ts` dosyasında):

```bash
scripts/eval/run.sh python3 model.pte tokenizer.json tokenizer_config.json plan
scripts/eval/run.sh python3 model.pte tokenizer.json tokenizer_config.json chat
```

20 Türkçe komut/sohbet cümlesiyle planlayıcı sonucu (24.12.2026, x86 masaüstü, XNNPACK 8da4w):

| Model | Doğru | Yanlış plan |
|---|---|---|
| Qwen 3 0.6B | 20/20 | 0 |
| Qwen 3 1.7B | 20/20 | 0 |

Bu küme geliştirme sırasında kullanıldı ve hatalar ona bakılarak düzeltildi; ilk ölçüm 16/20 idi. Yeni cümlelerde başarı daha düşük olacaktır.

- **0.6B sohbet için güvenilir değildir:** "Türkiye'nin başkenti İzmir" yanıtını verdi, Türkçesi sık sık bozuluyor. 1.7B daha tutarlı ama hâlâ anlamsız cümleler kurabiliyor; 4B en iyisi. Önemli bilgileri doğrulayın.
- Whisper sentetik Türkçe seste Base ile kaba hatalar yaptı ("ekle" → "erikle"), Small belirgin biçimde daha iyiydi. Gerçek insan sesiyle ölçülmedi.
- Ses efekti ~3 saniyelik sesi masaüstünde 10–30 ms'de işledi; telefonda daha yavaş olur.

## Fiziksel cihaz kontrol listesi

Aşağıdakilerin **hiçbiri yapılmadı**. Modelleri kurduktan sonra uçak modunu açıp uygulamayı kapatıp yeniden başlatın:

1. "Sen kimsin?" yazın: yanıt ve ses gelmeli, çekirdek düşünme → konuşma durumlarından geçmeli.
2. Mikrofonla "On dakika sonra ocağı kapatmamı hatırlat" deyin: metin doğru mu, adım "tamamlandı" mı?
3. Uygulamayı kapatın: bildirim geliyor mu? Android tam zamanlı alarm izni istenmediğinden bildirim gecikebilir.
4. Mikrofon ve bildirim iznini reddedin: açık hata görünmeli, başarı söylenmemeli.
5. Kayıt, üretim ve konuşma sırasında Durdur'a basın: hemen kesilmeli, mikrofon göstergesi sönmeli.
6. "Haritada Galata Kulesi'ni aç": önce onay istemeli, reddedince hiçbir şey açılmamalı.
7. Not ekleyin, uygulamayı zorla kapatın, açın: not durmalı, düzenlenip silinebilmeli.
8. İndirmeyi yarıda kesip sürdürün; indirirken uygulamayı arka plana alın.
9. TalkBack/VoiceOver, en büyük yazı boyutu ve hareket azaltma ile bütün ekranları gezin.
10. **Bellek ve ısı:** Ayarlar → Tanılama'yı açık tutarak başlangıç, ilk yanıt, 10 ve 20 dakikalık kullanım sonrası bellek, ısı ve belirteç/sn değerlerini yazın. Isı "yüksek" olur ya da uygulama kapanırsa küçük modele geçip `src/core/models.ts` eşiklerini yükseltin.

## Hata ayıklama

| Belirti | Bakılacak yer |
|---|---|
| "DeviceHealth" ya da yerel modül bulunamadı | Expo Go kullanılıyor; development build kurun |
| Yerel paket ya da `app.json` değişti | `npx expo prebuild --clean` ve yeniden derleyin |
| Uygulama model yüklerken kapanıyor | `adb logcat \| grep -iE "lowmemory\|ExecuTorch"`; iOS'ta Xcode → Devices → JetsamEvent |
| Android hataları | `adb logcat "*:E" ReactNativeJS:V` |
| R8 küçültmesi | Bilerek kapalı: sherpa'nın JNI sınıfları için koruma kuralı yok, açılırsa ses sentezi sürüm derlemesinde çöker |
| Bütünlük hatası | Dosya kaynakta değişmiş olabilir; `src/core/models.ts` değerlerini resmî kaynakla karşılaştırın |

Simgeleri yeniden üretmek için `node scripts/make-icons.js` (Playwright gerekir).
