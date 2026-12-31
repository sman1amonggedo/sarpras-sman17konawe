// Service worker e-Sarpras: aplikasi bisa dibuka offline setelah SATU KALI dibuka online.
//
// Dua nilai di bawah diisi otomatis saat build (plugin "isi-daftar-offline" di vite.config.ts):
// daftar semua file hasil build, dan versi yang dihitung dari isinya. Saat `npm run dev` nilainya
// kosong, jadi mode offline hanya berlaku pada hasil build.
const VERSI = '__VERSI_BUILD__';
const DAFTAR_FILE = [/*__DAFTAR_FILE__*/];

const CACHE_PREFIX = 'e-sarpras-cache-';
const CACHE_NAME = CACHE_PREFIX + VERSI;

// Batas tunggu internet sebelum halaman dibuka dari simpanan perangkat.
const NETWORK_TIMEOUT_MS = 6000;

// Server membalas alamat file yang tidak ada dengan index.html (lihat rewrites di vercel.json).
// Balasan seperti itu tidak boleh tersimpan sebagai file JS/CSS/gambar.
const isHtml = (response) => (response.headers.get('content-type') || '').includes('text/html');

async function simpanFile(cache, path) {
  // Nama file di /assets/ memuat hash isinya, jadi salinan dari versi sebelumnya boleh dipakai lagi.
  if (path.startsWith('/assets/')) {
    const lama = await caches.match(path);
    if (lama) return cache.put(path, lama);
  }
  // Internet sering tersendat: tiap file dicoba 3 kali sebelum menyerah.
  for (let coba = 1; ; coba++) {
    try {
      const response = await fetch(path, {
        ...(path.startsWith('/assets/') ? {} : { cache: 'reload' }),
        ...(AbortSignal.timeout ? { signal: AbortSignal.timeout(120000) } : {})
      });
      if (!response.ok || (path !== '/' && isHtml(response))) {
        throw new Error(`Gagal menyimpan ${path} untuk mode offline`);
      }
      return await cache.put(path, response);
    } catch (e) {
      if (coba === 3 || e.name === 'QuotaExceededError') throw e;
      await new Promise((r) => setTimeout(r, 1500 * coba));
    }
  }
}

// Kabari halaman yang terbuka tentang kemajuan/kegagalan (lihat src/simpananAplikasi.ts).
async function kabari(pesan) {
  try {
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) c.postMessage(pesan);
  } catch (e) { /* penanda saja, jangan mengganggu pemasangan */ }
}

// Install: simpan SEMUA file aplikasi. Kalau satu saja gagal, versi ini batal dipasang, versi lama
// tetap dipakai, dan browser mencoba lagi saat aplikasi dibuka berikutnya.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    let selesai = 0;
    const total = DAFTAR_FILE.length;
    // Tunggu semua file dulu walau ada yang gagal, supaya percobaan berikutnya tinggal melengkapi.
    const hasil = await Promise.allSettled(DAFTAR_FILE.map(async (path) => {
      await simpanFile(cache, path);
      kabari({ jenis: 'simpan-maju', selesai: ++selesai, total });
    }));
    const gagal = hasil.find((h) => h.status === 'rejected');
    if (gagal) {
      await kabari({ jenis: 'simpan-gagal', pesan: `${gagal.reason?.name || ''} ${gagal.reason?.message || gagal.reason}` });
      throw gagal.reason;
    }
    await self.skipWaiting();
  })());
});

// Activate: hapus simpanan lama, kecuali satu versi sebelumnya - tab yang masih terbuka dengan
// versi itu mungkin belum memuat semua filenya (mis. modul cetak PDF).
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const lama = (await caches.keys()).filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME);
    await Promise.all(lama.slice(0, -1).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

const dariSimpanan = async (path) => (await caches.open(CACHE_NAME)).match(path);

// Halaman: internet dulu supaya selalu versi terbaru; kalau gagal/lambat, pakai simpanan.
async function bukaHalaman(request) {
  const jaringan = fetch(request);
  jaringan.catch(() => {});
  try {
    const response = await Promise.race([
      jaringan,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT_MS))
    ]);
    if (response.status < 500) return response;
    return (await dariSimpanan('/')) || response;
  } catch (e) {
    return (await dariSimpanan('/')) || jaringan;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Hanya file aplikasi sendiri. Lalu lintas Firebase (domain lain) dan /api tidak dicegat.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(bukaHalaman(request));
  } else if (url.pathname.startsWith('/assets/')) {
    // Isi file ber-hash tidak pernah berubah: langsung dari simpanan, lebih cepat dan hemat kuota.
    event.respondWith(caches.match(url.pathname).then((tersimpan) => tersimpan || fetch(request)));
  } else {
    event.respondWith(fetch(request).catch(async () => (await dariSimpanan(url.pathname)) || Response.error()));
  }
});
