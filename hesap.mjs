// Fiyat verisinin hesap ve denetim kuralları. Ağ erişimi yoktur; hepsi denenebilir saf işlevlerdir.

/** Plaka sırasıyla 81 il (uygulamadaki adlarla aynı). */
export const ILLER = [
  'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Amasya', 'Ankara', 'Antalya', 'Artvin', 'Aydın', 'Balıkesir',
  'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa', 'Çanakkale', 'Çankırı', 'Çorum', 'Denizli',
  'Diyarbakır', 'Edirne', 'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir', 'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkâri',
  'Hatay', 'Isparta', 'Mersin', 'İstanbul', 'İzmir', 'Kars', 'Kastamonu', 'Kayseri', 'Kırklareli', 'Kırşehir',
  'Kocaeli', 'Konya', 'Kütahya', 'Malatya', 'Manisa', 'Kahramanmaraş', 'Mardin', 'Muğla', 'Muş', 'Nevşehir',
  'Niğde', 'Ordu', 'Rize', 'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas', 'Tekirdağ', 'Tokat',
  'Trabzon', 'Tunceli', 'Şanlıurfa', 'Uşak', 'Van', 'Yozgat', 'Zonguldak', 'Aksaray', 'Bayburt', 'Karaman',
  'Kırıkkale', 'Batman', 'Şırnak', 'Bartın', 'Ardahan', 'Iğdır', 'Yalova', 'Karabük', 'Kilis', 'Osmaniye', 'Düzce',
];
export const YAKITLAR = ['Benzin', 'Motorin', 'LPG'];
/** EPDK'de İstanbul iki yakadır (341 Anadolu, 342 Avrupa); ikisi tek il olarak değerlendirilir. */
export const ilKodlari = (plaka) => (plaka === 34 ? [341, 342] : [plaka]);

/** Makul fiyat aralığı (TL). Dışındaki değer veri hatası sayılır. */
const ARALIK = { Benzin: [20, 400], Motorin: [20, 400], LPG: [10, 300], ev1: [0.5, 40], ev2: [0.5, 60] };
const makul = (yakit, x) => typeof x === 'number' && Number.isFinite(x) && x >= ARALIK[yakit][0] && x <= ARALIK[yakit][1];

export const kurus = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
export const ortanca = (xs) => {
  const s = [...xs].sort((a, b) => a - b), o = s.length >> 1;
  return s.length % 2 ? s[o] : (s[o - 1] + s[o]) / 2;
};
const DUZ = { 'Kurşunsuz Benzin 95 Oktan': 'Benzin', Motorin: 'Motorin' };
const gun = (iso) => Date.parse(iso) / 864e5;

/**
 * Bir ilde dağıtım şirketlerinin EPDK'ye bildirdiği fiyatların ortancası.
 * Yıllardır güncellenmemiş bildirimler (30 günden eski) ve ortancadan %10'dan fazla sapanlar sayılmaz; en az 5 şirket gerekir.
 */
export function ilOrtancasi(fiyatlar) {
  const temiz = fiyatlar.filter((x) => Number.isFinite(x) && x > 0);
  if (temiz.length < 5) return null;
  const orta = ortanca(temiz);
  const yakin = temiz.filter((x) => Math.abs(x / orta - 1) <= 0.1);
  return yakin.length >= 5 ? kurus(ortanca(yakin)) : null;
}

/** EPDK "İllere Göre Akaryakıt Bayi Fiyatları" yanıtı → { Benzin, Motorin }. */
export function akaryakit(satirlar) {
  const out = {};
  for (const [tip, yakit] of Object.entries(DUZ)) {
    const ayni = satirlar.filter((r) => r.YakitTipi === tip && r.GecerlilikTarihi);
    const son = Math.max(...ayni.map((r) => gun(r.GecerlilikTarihi)));
    const x = ilOrtancasi(ayni.filter((r) => son - gun(r.GecerlilikTarihi) <= 30).map((r) => r.OrtalamaFiyat));
    if (x && makul(yakit, x)) out[yakit] = x;
  }
  return out;
}

/** EPDK "İllere Göre LPG Fiyatları" yanıtı → { LPG }. Tüp ve dökme gaz sayılmaz. */
export function otogaz(satirlar) {
  const x = ilOrtancasi(satirlar.filter((r) => r.yakitTuru === 'Otogaz').map((r) => r.fiyat));
  return x && makul('LPG', x) ? { LPG: x } : {};
}

/** EPDK günlük bültenleri: en yüksek hacimli 8 dağıtıcının Türkiye ortalaması. */
export function bulten(satirlar) {
  const al = (ad) => satirlar.find((r) => r['Yakıt'] === ad && r['Ölçü Birimi'] === 'Litre')?.Fiyat;
  const ham = { Benzin: al('Kurşunsuz Benzin 95 Oktan'), Motorin: al('Motorin'), LPG: al('Otogaz') };
  return Object.fromEntries(Object.entries(ham).filter(([y, x]) => makul(y, x)).map(([y, x]) => [y, kurus(x)]));
}

/** Evde kullanılan elektriğin vergiler dahil fiyatı: (enerji × 1,05 BTV + dağıtım) × 1,10 KDV; kuruş → TL. */
export const evFiyati = (enerjiKr, dagitimKr) => kurus(((enerjiKr * 1.05 + dagitimKr) * 1.1) / 100);

/** EPDK tarife tablosunun satırları (hücre dizileri) → { ev1, ev2 }; tablo beklendiği gibi değilse null. */
export function evTarifesi(satirlar) {
  const bul = (re) => satirlar.find((r) => r.some((c) => typeof c === 'string' && re.test(c)));
  const fiyat = (r) => {
    const s = (r ?? []).filter((c) => typeof c === 'number');
    return s.length >= 2 ? evFiyati(s[0], s.at(-1)) : NaN;
  };
  const ev1 = fiyat(bul(/^Mesken \(8 kWh\/gün ve altı\)/)), ev2 = fiyat(bul(/^Mesken \(8 kWh\/gün üstü\)/));
  return makul('ev1', ev1) && makul('ev2', ev2) && ev2 >= ev1 && ev2 < ev1 * 4 ? { ev1, ev2 } : null;
}

const degisim = (yeni, eski) => yeni / eski - 1;

/**
 * Çekilen verileri son yayımlananla birleştirir ve denetler.
 *  - Türkiye geneli bir günde %15'ten fazla oynarsa hiçbir şey yayımlanmaz (hata fırlatır).
 *  - İl fiyatı Türkiye genelinden %12'den fazla saparsa veya ülke geneliyle uyumsuz biçimde %10'dan fazla sıçrarsa alınmaz.
 *  - Alınamayan veya reddedilen değerde son doğrulanmış değer ve onun tarihi korunur.
 */
export function birlestir(eski, yeni, { tarih, kontrol }) {
  const uyari = [];
  const turkiye = { ...(eski?.turkiye ?? {}) };
  for (const y of YAKITLAR) {
    const x = yeni.turkiye?.[y], once = eski?.turkiye?.[y];
    if (!x) { uyari.push(`Türkiye ${y} alınamadı, son değer korundu`); continue; }
    if (once && Math.abs(degisim(x, once.fiyat)) > 0.15) throw new Error(`Türkiye ${y} ${once.fiyat} → ${x}: olağan dışı, yayımlanmadı`);
    turkiye[y] = { fiyat: x, tarih };
  }
  const iller = {};
  for (const il of ILLER) {
    const satir = { ...(eski?.iller?.[il] ?? {}) };
    for (const y of YAKITLAR) {
      const x = yeni.iller?.[il]?.[y], once = satir[y], genel = turkiye[y]?.fiyat;
      if (!x) { uyari.push(`${il} ${y} alınamadı`); continue; }
      if (!makul(y, x) || (genel && Math.abs(degisim(x, genel)) > 0.12)) { uyari.push(`${il} ${y} ${x} Türkiye genelinden çok farklı, alınmadı`); continue; }
      const genelOnce = eski?.turkiye?.[y]?.fiyat;
      if (once && Math.abs(degisim(x, once.fiyat)) > 0.1 && Math.abs(degisim(x, once.fiyat) - (genel && genelOnce ? degisim(genel, genelOnce) : 0)) > 0.05) {
        uyari.push(`${il} ${y} ${once.fiyat} → ${x} sıçraması doğrulanmadı, alınmadı`);
        continue;
      }
      satir[y] = { fiyat: x, tarih };
    }
    if (Object.keys(satir).length) iller[il] = satir;
  }
  let elektrik = eski?.elektrik ?? null;
  if (yeni.elektrik) {
    const e = yeni.elektrik;
    if (elektrik && Math.abs(degisim(e.ev1, elektrik.ev1)) > 0.8) uyari.push('Elektrik tarifesi olağan dışı değişti, son değer korundu');
    else elektrik = { ...e, tarih };
  } else uyari.push('Elektrik tarifesi alınamadı, son değer korundu');
  return { veri: { surum: 1, kontrol, para: 'TRY', birim: { Benzin: 'L', Motorin: 'L', LPG: 'L', Elektrik: 'kWh' }, kaynak: KAYNAK, turkiye, iller, elektrik }, uyari };
}

export const KAYNAK = {
  ad: 'EPDK',
  adres: 'https://www.epdk.gov.tr/Detay/Icerik/3-0-226/web-servisler',
  turkiye: 'EPDK günlük bülteni: en yüksek hacimli 8 dağıtıcının ortalaması',
  iller: 'Dağıtım şirketlerinin EPDK’ye il il bildirdiği bayi fiyatlarının ortancası',
  elektrik: 'EPDK mesken alçak gerilim tarifesi, vergiler dahil. ev1: günde ortalama 8 kWh’ye kadar, ev2: üstü',
};

/** EPDK'de ayrı iki yaka olan İstanbul: iki değerin ortası. Yalnızca her iki yakada da bulunan yakıt alınır. */
export const yakalar = (parcalar) => {
  if (parcalar.length === 1) return parcalar[0];
  return Object.fromEntries(YAKITLAR.filter((y) => parcalar.every((p) => p[y])).map((y) => [y, kurus(parcalar.reduce((a, p) => a + p[y], 0) / parcalar.length)]));
};

/** EPDK verisini derleyen açık dosya (iller.csv) → il → yakıt. Yapısı değişmişse hata fırlatır. */
export function derlemeOku(metin, bugun) {
  const [bas, ...satir] = metin.trim().split(/\r?\n/).map((l) => l.split(','));
  const s = (ad) => bas.indexOf(ad);
  const alan = { Benzin: s('benzin_tl'), Motorin: s('motorin_tl'), LPG: s('lpg_tl') };
  if ([s('il_kodu'), s('yururluk'), ...Object.values(alan)].some((i) => i < 0)) throw new Error('derleme dosyasının yapısı değişmiş');
  const kodlar = new Map(satir.filter((r) => Date.parse(bugun) - Date.parse(r[s('yururluk')]) <= 45 * 864e5).map((r) => [
    Number(r[s('il_kodu')]),
    Object.fromEntries(YAKITLAR.map((y) => [y, Number(r[alan[y]])]).filter(([y, x]) => makul(y, x))),
  ]));
  const out = {};
  ILLER.forEach((il, i) => {
    const p = ilKodlari(i + 1).map((k) => kodlar.get(k));
    if (p.every(Boolean)) out[il] = yakalar(p);
  });
  if (Object.keys(out).length < 75) throw new Error(`derleme dosyasında yalnızca ${Object.keys(out).length} il var`);
  return out;
}

/** Resmî örnekler toplu veriyle aynı mı? Her örnekte her yakıt en çok %0,5 sapabilir; en az 2 il ve 4 değer gerekir. */
export function dogrula(toplu, ornek) {
  let il = 0, deger = 0;
  const fark = [];
  for (const [ad, f] of Object.entries(ornek)) {
    const ayni = YAKITLAR.filter((y) => f[y]);
    if (ayni.length) il++;
    for (const y of ayni) {
      deger++;
      const x = toplu?.[ad]?.[y];
      if (!x || Math.abs(x / f[y] - 1) > 0.005) fark.push(`${ad} ${y}: resmî ${f[y]}, toplu ${x ?? 'yok'}`);
    }
  }
  return { tamam: il >= 2 && deger >= 4 && !fark.length, yeterli: il >= 2 && deger >= 4, fark };
}

/** Her gün farklı üç il; 27 günde 81 ilin tamamı resmî servisle karşılaştırılmış olur. */
export const ornekIller = (tarih) => {
  const n = Math.floor(Date.parse(tarih) / 864e5) % 27;
  return [n, n + 27, n + 54].map((i) => ILLER[i]);
};

/** EPDK tarife listesi → yürürlükteki son tablo { gecerli, kimlik }. */
export function sonTarife(liste, bugun) {
  const tablolar = (liste?.model ?? []).flatMap((m) => m.FastAccessDetail ?? []).flatMap((d) => {
    const t = /^\s*(\d{1,2})\/(\d{1,2})\/(20\d{2}).*tarife tablo/i.exec(d.Title ?? '');
    return t && d.ContentId ? [{ gecerli: `${t[3]}-${t[2].padStart(2, '0')}-${t[1].padStart(2, '0')}`, kimlik: d.ContentId }] : [];
  });
  return tablolar.filter((t) => t.gecerli <= bugun).sort((a, b) => b.gecerli.localeCompare(a.gecerli))[0] ?? null;
}

/** Yalnızca fiyatlar karşılaştırılır; tarih değişikliği tek başına yeni sürüm gerektirmez. */
const fiyatlar = (v) => JSON.stringify([
  YAKITLAR.map((y) => v?.turkiye?.[y]?.fiyat ?? null),
  ILLER.map((il) => YAKITLAR.map((y) => v?.iller?.[il]?.[y]?.fiyat ?? null)),
  v?.elektrik?.ev1 ?? null, v?.elektrik?.ev2 ?? null, v?.elektrik?.gecerli ?? null,
]);
/** Fiyat aynıysa en çok 5 günde bir "hâlâ geçerli" damgası yenilenir; böylece gereksiz kayıt oluşmaz ama veri bayatlamış görünmez. */
export const yayimlanmali = (eski, yeni) =>
  !eski || fiyatlar(eski) !== fiyatlar(yeni) || Date.parse(yeni.kontrol) - Date.parse(eski.kontrol) >= 5 * 864e5 - 36e5;
