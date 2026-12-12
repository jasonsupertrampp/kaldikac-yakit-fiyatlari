// Günlük yakıt fiyatı güncellemesi. Ek paket, anahtar, sunucu veya yapay zekâ kullanmaz: yalnızca Node.
//   node guncelle.mjs          → fiyatlar.json (yalnızca gerekiyorsa yazılır)
//   node guncelle.mjs --tara   → toplu dosyayı atlayıp 81 ili resmî servisten tek tek tarar (~85 dk; deneme için)
//
// Yöntem (birkaç dakika):
//   1. EPDK günlük bültenleri: Türkiye geneli benzin, motorin, LPG (2 istek).
//   2. EPDK'nin il il bildirimlerini derleyen açık dosya: 81 il × 3 yakıt (1 istek).
//   3. Her gün değişen üç il EPDK'nin kendi servisinden sorulur ve 2. adımla karşılaştırılır.
//   4. Uyuşmazsa: son yayımlanan hâlâ doğruysa ona dokunulmaz; değilse 81 il resmî servisten taranır.
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ILLER, YAKITLAR, akaryakit, birlestir, bulten, derlemeOku, dogrula, evTarifesi, ilKodlari, ornekIller, otogaz, sonTarife, yakalar, yayimlanmali } from './hesap.mjs';

const DOSYA = new URL('./fiyatlar.json', import.meta.url);
const TARA = process.argv.includes('--tara');
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const not = (...x) => console.log(new Date().toISOString().slice(11, 19), ...x);

/** EPDK servisleri GET isteğinde gövde bekler; fetch buna izin vermediği için https kullanılır. */
const istek = (adres, { yontem = 'GET', govde, sure = 60_000, ham = false } = {}) => new Promise((tamam, hata) => {
  const yuk = govde ? JSON.stringify(govde) : '';
  const r = https.request(adres, { method: yontem, timeout: sure, headers: { Accept: '*/*', 'User-Agent': 'yakit-fiyat-verisi/1.0', ...(yuk ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(yuk) } : {}) } }, (s) => {
    const p = [];
    s.on('data', (x) => p.push(x));
    s.on('error', hata);
    s.on('end', () => {
      const b = Buffer.concat(p);
      if (s.statusCode !== 200) return hata(Object.assign(new Error(`HTTP ${s.statusCode}`), { kod: s.statusCode }));
      if (ham) return tamam(b);
      try { tamam(JSON.parse(b.toString('utf8'))); } catch { hata(new Error('JSON okunamadı')); }
    });
  });
  r.on('timeout', () => r.destroy(new Error('zaman aşımı')));
  r.on('error', hata);
  r.end(yuk);
});

const EPDK = 'https://apigateway.epdk.gov.tr/';
/** Servis dakikada bir istek kabul eder; sınır dolunca beklenir, servise yüklenilmez. */
async function epdk(yol, govde, deneme = 4) {
  for (let i = 1; ; i++) {
    try {
      const y = await istek(EPDK + yol, { govde });
      return Array.isArray(y) ? y : y.data ?? [];
    } catch (e) {
      if (i >= deneme) throw e;
      await bekle(e.kod === 429 ? 25_000 : 10_000 * i);
    }
  }
}

const tr = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(d);
const bugun = tr(new Date());
const noktali = (iso) => iso.split('-').reverse().join('.');
const dun = tr(new Date(Date.now() - 864e5));

/** Türkiye geneli: bugünün bülteni henüz yoksa dünkü. */
async function turkiye() {
  const out = {};
  for (const yol of ['petrolBayiSatisFiyatBulten', 'lpgBayiSatisFiyatBultenGunluk'])
    for (const g of [bugun, dun]) {
      try {
        const x = bulten(await epdk(yol, { raporTarihi: noktali(g) }));
        if (Object.keys(x).length) { Object.assign(out, x); break; }
      } catch (e) { not(yol, g, e.message); }
    }
  return out;
}

/** Verilen illeri dakikada bir istekle sorar. Üst üste 4 hata olursa servis kapalı sayılır ve bırakılır. */
async function sor(yol, govde, oku, liste) {
  const out = {};
  let hata = 0;
  for (const [n, il] of liste.entries()) {
    const parca = [];
    for (const kod of ilKodlari(ILLER.indexOf(il) + 1)) {
      const basla = Date.now();
      try { parca.push(oku(await epdk(yol, govde(kod)))); hata = 0; } catch (e) { hata++; not(yol, il, e.message); parca.push({}); }
      if (hata >= 4) { not(yol, 'yanıt vermiyor, bırakıldı'); return out; }
      if (n < liste.length - 1) await bekle(Math.max(0, 61_000 - (Date.now() - basla)));
    }
    out[il] = yakalar(parca);
    if (n % 10 === 9) not(yol, n + 1, 'il');
  }
  return out;
}

/** Resmî servis: akaryakıt ve LPG ayrı servislerdir, yan yana sorulur. */
async function resmi(liste) {
  const [a, l] = await Promise.all([
    sor('petrolPiyasasiIllereGoreAkaryakitFiyatlari', (ilPlakaKodu) => ({ ilPlakaKodu }), akaryakit, liste),
    sor('lpgPiyasasiIllereGoreFiyatlari', (ilPlakakodu) => ({ yururlulukTarihi: noktali(bugun), ilPlakakodu }), otogaz, liste),
  ]);
  return Object.fromEntries(liste.map((il) => [il, { ...a[il], ...l[il] }]));
}

async function iller(genel) {
  if (TARA) return resmi(ILLER);
  const toplu = await istek('https://guncelakaryakitfiyatlari.com/veri/iller.csv', { ham: true })
    .then((b) => derlemeOku(b.toString('utf8'), bugun)).catch((e) => (not('toplu dosya:', e.message), null));
  const ornek = await resmi(ornekIller(bugun));
  not('resmî örnek', JSON.stringify(ornek));
  const d = dogrula(toplu, ornek);
  if (toplu && d.tamam) { not('toplu dosya resmî örneklerle aynı'); return toplu; }
  d.fark.forEach((f) => not('fark', f));
  // Resmî servis kapalıysa doğrulanamayan yeni veri yayımlanmaz; son doğrulanmış il fiyatları kalır.
  if (!d.yeterli) { not('resmî örnek alınamadı; il fiyatları güncellenmedi'); return {}; }
  const sade = (v) => Object.fromEntries(Object.entries(v ?? {}).map(([il, f]) => [il, Object.fromEntries(Object.entries(f).map(([y, x]) => [y, x.fiyat]))]));
  const genelAyni = YAKITLAR.every((y) => eski?.turkiye?.[y]?.fiyat === genel[y]);
  if (genelAyni && dogrula(sade(eski?.iller), ornek).tamam) { not('fiyatlar dünküyle aynı'); return sade(eski.iller); }
  not('toplu dosya henüz güncel değil; 81 il resmî servisten taranıyor');
  return resmi(ILLER);
}

/** EPDK'nin son elektrik tarife tablosu (xlsx). Excel dosyası zip olduğu için unzip yeterlidir. */
async function elektrik() {
  const liste = await istek('https://www.epdk.gov.tr/Detay/GetFastAccessList', { yontem: 'POST', govde: { fId: '1327' }, ham: true });
  const son = sonTarife(JSON.parse(liste.toString('utf8')), bugun);
  if (!son) throw new Error('tarife listesi okunamadı');
  // Yürürlükteki tablo zaten yayımlandıysa dosya yeniden indirilmez.
  if (eski?.elektrik?.gecerli === son.gecerli) { const { ev1, ev2, gecerli } = eski.elektrik; return { ev1, ev2, gecerli }; }
  const klasor = mkdtempSync(join(tmpdir(), 'tarife-'));
  try {
    const yol = join(klasor, 't.xlsx');
    writeFileSync(yol, await istek('https://www.epdk.gov.tr/Detay/DownloadDocument?id=' + encodeURIComponent(son.kimlik), { ham: true }));
    const ac = (ad) => execFileSync('unzip', ['-p', yol, ad], { encoding: 'utf8', maxBuffer: 2e7 });
    const yazi = [...ac('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((x) => x[1].replace(/<[^>]*>/g, '').trim());
    const satirlar = [...ac('xl/worksheets/sheet1.xml').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) =>
      [...r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].flatMap(([, oz, ic = '']) => {
        const v = /<v>([^<]*)/.exec(ic)?.[1];
        return v === undefined ? [] : [/t="s"/.test(oz) ? yazi[v] : Number(v)];
      }));
    const ev = evTarifesi(satirlar);
    if (!ev) throw new Error('tarife tablosu beklenen biçimde değil');
    return { ...ev, gecerli: son.gecerli };
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
}

const eski = existsSync(DOSYA) ? JSON.parse(readFileSync(DOSYA, 'utf8')) : null;
const genel = await turkiye();
const yeni = {
  turkiye: genel,
  elektrik: await elektrik().catch((e) => (not('elektrik', e.message), null)),
  iller: await iller(genel).catch((e) => (not('iller', e.message), {})),
};
const { veri, uyari } = birlestir(eski, yeni, { tarih: bugun, kontrol: new Date().toISOString().slice(0, 19) + 'Z' });
uyari.slice(0, 12).forEach((u) => not('UYARI', u));
if (uyari.length > 12) not('UYARI', `… ve ${uyari.length - 12} uyarı daha`);
const alinan = Object.values(yeni.iller).filter((x) => x.Benzin).length;
not('Türkiye', JSON.stringify(yeni.turkiye), 'il', alinan, 'elektrik', JSON.stringify(yeni.elektrik));
// Hiçbir şey alınamadıysa dosyaya dokunulmaz ve iş "başarısız" görünür; son doğrulanmış fiyatlar yerinde kalır.
if (!yeni.turkiye.Benzin && !alinan) {
  console.error('Kaynakların hiçbirine ulaşılamadı; son doğrulanmış veri korundu.');
  process.exit(1);
}
if (yayimlanmali(eski, veri)) {
  writeFileSync(DOSYA, JSON.stringify(veri) + '\n');
  not('fiyatlar.json yazıldı');
} else not('Fiyat değişmedi; dosyaya dokunulmadı');
