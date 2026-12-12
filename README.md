# Yakıt fiyatı verisi

Türkiye geneli ve 81 il için benzin, motorin ve LPG; evde kullanım için elektrik fiyatı. Tek küçük dosya: [`fiyatlar.json`](fiyatlar.json) (yaklaşık 13 KB).

| Alan | Anlamı |
|---|---|
| `kontrol` | Verinin son doğrulandığı an (UTC) |
| `turkiye` | EPDK günlük bülteni: en yüksek hacimli 8 dağıtıcının ortalaması (TL/L) |
| `iller` | Dağıtım şirketlerinin EPDK'ye o il için bildirdiği bayi fiyatlarının ortancası (TL/L) |
| `elektrik` | EPDK mesken tarifesi, vergiler dahil (TL/kWh). `ev1`: günde ortalama 8 kWh'ye kadar, `ev2`: üstü. `gecerli`: tarifenin yürürlük günü |
| `tarih` | O değerin doğrulandığı gün |

İstasyondaki fiyat; indirim, kampanya veya istasyona göre farklı olabilir. Halka açık şarj fiyatları işletmeye göre değiştiği ve resmî bir fiyat verisi bulunmadığı için yer almaz.

## Nasıl güncellenir

Her sabah 05.00’te (Türkiye) GitHub Actions `guncelle.mjs` dosyasını çalıştırır (ek paket, anahtar, sunucu veya yapay zekâ yoktur):

1. EPDK bültenlerinden Türkiye geneli alınır.
2. İl fiyatları tek istekle, EPDK verisini derleyen açık dosyadan alınır.
3. Her gün değişen üç il EPDK'nin kendi servisinden sorulup karşılaştırılır; 27 günde bütün iller denetlenmiş olur.
4. Uyuşmazsa 81 il resmî servisten, servisin sınırına uyularak (dakikada bir istek) taranır.

Olağan dışı, eksik veya doğrulanamayan değer yayımlanmaz; son doğrulanmış değer ve tarihi korunur. Fiyat değişmediyse kayıt oluşturulmaz (yalnızca beş günde bir doğrulama tarihi yenilenir).

## Kaynak

Kaynak: [EPDK](https://www.epdk.gov.tr/Detay/Icerik/3-0-226/web-servisler); il fiyatlarını derleyen: [Güncel Akaryakıt Fiyatları](https://guncelakaryakitfiyatlari.com). Bu depo EPDK'nin veya herhangi bir akaryakıt şirketinin resmî yayını değildir.
