# Yankı Partisi

Tarayıcıda çalışan, 2–4 oyuncu için özgün ses taklidi oyunu. `index.html` uygulamanın girişidir; derleme adımı yoktur.

## Yerelde açma

Mikrofon ve WebRTC özellikleri için sayfayı `file://` ile değil, `localhost` veya HTTPS üzerinden aç. Bir statik dosya sunucusuyla `outputs/` klasörünü servis et ve `index.html` sayfasına git.

## İki kişiyle deneme

1. Oyuncu 1 `index.html` sayfasını açıp adını yazar ve **Oda kur** düğmesine basar.
2. Oda ekranında sahne adını ve karakter rengini/aksesuarını seçer. **Mikrofonu hazırla** düğmesine basıp tarayıcı izin isteğini kabul eder. Davet kodunu diğer oyunculara iletir.
3. En fazla üç oyuncu aynı yayındaki sayfayı açar, kodu girip **Katıl** düğmesine basar ve kendi sahne adını, görünümünü ve mikrofonunu hazırlar.
4. Kurucu ses paketini ve tur sayısını seçip oyunu başlatır. Herkes aynı örneği duyar; geri sayımdan sonra mikrofonlar aynı anda 4,2 saniye kayıt alır.
5. Taklitler perde, ritim ve zamanlamaya göre puanlanır. Çark puan ekleyebilir veya kayıtları komik ses filtresiyle çalabilir.

Birden fazla pencere aynı bilgisayardaysa ses geri beslemesini azaltmak için kulaklık kullan. Pencereler aynı mikrofonu paylaşabilir; farklı cihazlarda yapılan kayıt daha iyi bir eşleşme testi verir.

## Çevrimiçi bağlantı

Oda kodu, PeerJS Cloud ile eşin tarayıcısını bulur; örnek sesler, kayıtlar ve özel paket içeriği oyuncular arasında WebRTC veri kanalıyla gider. Kendi PeerServer uygulaman gerekmez. Bu nedenle oyun bağlantı sırasında internete ihtiyaç duyar. Bazı kurumsal ağlar ve katı NAT ayarları doğrudan WebRTC bağlantısını engelleyebilir; bu durumda başka bir ağ dene.

## Ses paketleri

- Hazır seslerin listesi `sounds/manifest.json` dosyasında. Yeni statik ses eklemek için dosyayı `sounds/` içine koyup manifeste bir öğe ekle.
- Kişisel paketler, ses ekleme/kayıt, yeniden adlandırma ve silme bu cihazın IndexedDB alanında saklanır.
- Kurucu kişisel paket seçerse oyun başlamadan önce paket küçük parçalara bölünüp oyuncuya gönderilir. Depolama alanı yetmezse arayüz bunu bildirir.

## Blender sahnesi

Blender bu geliştirme ortamında kurulu değildi; tarayıcıdaki özgün sahne doğrudan Three.js geometrileriyle oluşturuldu. `blender/create_yanki_scene.py` Blender 3.6+ ile ayrı bir `.blend` ve `.glb` sahne üretir; animasyon kanalları `idle`, `talking`, `happy` ve `sad` olarak adlandırılmıştır. Betiği Blender'ın kurulu olduğu bilgisayarda şu komutla çalıştır:

```powershell
cd .\outputs
blender --background --python .\blender\create_yanki_scene.py
```

GLB `blender/yanki-partisi.glb` yoluna çıkar. Sahnede dört özgün karakter, ışıklı sahne, dekorlar, çark ve her karakter için eylem klipleri yer alır.

## Yayına alma

`outputs/` klasörünün içeriğini statik barındırmaya (GitHub Pages dâhil) koy. Klasör yapısını koru: HTML yanında `styles.css`, `src/` ve `sounds/` olmalı. Three.js ve PeerJS sürüm bağlantıları `index.html` içinde sabitlenmiştir.

Android uygulama kabuğu ve APK derleme adımları için [Android rehberine](android/README.md) bak.
