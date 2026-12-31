// Memasang service worker (penyimpan file aplikasi supaya bisa dibuka tanpa internet) dan memberi tahu
// UI keadaannya. Kalau pemasangan gagal, dicoba lagi sendiri tanpa perlu membuka ulang aplikasi.

/** Penyebab perangkat belum siap offline, beserta yang bisa dilakukan pemakai. */
export interface Sebab { judul: string; penjelasan: string; saran: string }

export interface SimpananAplikasi {
  status: 'memasang' | 'siap' | 'gagal';
  selesai: number;
  total: number;
  sebab: Sebab | null; // terisi saat gagal
}

let keadaan: SimpananAplikasi = { status: 'memasang', selesai: 0, total: 0, sebab: null };
const pendengar = new Set<() => void>();
export const ambilSimpananAplikasi = () => keadaan;
export function dengarkanSimpananAplikasi(p: () => void): () => void {
  pendengar.add(p);
  return () => { pendengar.delete(p); };
}
function ubah(baru: Partial<SimpananAplikasi>): void {
  keadaan = { ...keadaan, ...baru };
  pendengar.forEach(p => p());
}

const BATAS_DIAM_MS = 90000; // tidak ada kemajuan selama ini = dianggap macet
const JEDA_ULANG_MS = [5000, 15000, 30000, 60000];
let percobaan = 0;
let berjalan = false;
let memeriksa = false;
let pesanGagal = ''; // dari service worker
let timerUlang: ReturnType<typeof setTimeout> | null = null;
let timerDiam: ReturnType<typeof setTimeout> | null = null;

export const SEBAB_INTERNET_PUTUS: Sebab = {
  judul: 'Internet terputus',
  penjelasan: 'Perangkat ini sedang tidak tersambung ke internet, jadi penyimpanan belum bisa diselesaikan.',
  saran: 'Sambungkan ke Wi-Fi atau data seluler. Dilanjutkan otomatis setelah tersambung.'
};
const SEBAB_BROWSER: Sebab = {
  judul: 'Browser ini tidak mendukung offline',
  penjelasan: 'Internet dan server berfungsi, tetapi browser ini menolak menyimpan aplikasi. Biasanya terjadi di mode penyamaran, atau di browser yang menumpang di dalam aplikasi lain.',
  saran: 'Selama ada internet tetap bisa dipakai. Untuk bekerja tanpa internet, buka alamat ini lewat Chrome biasa.'
};

/** Cari penyebab sebenarnya: periksa pesan error, sisa penyimpanan, lalu apakah server terjangkau. */
async function cariSebab(pesan: string): Promise<Sebab> {
  if (!('serviceWorker' in navigator)) return SEBAB_BROWSER;
  const sisa = await navigator.storage?.estimate?.().then(e => (e.quota || 0) - (e.usage || 0)).catch(() => Infinity) ?? Infinity;
  if (/quota/i.test(pesan) || sisa < 10_000_000) return {
    judul: 'Penyimpanan perangkat penuh',
    penjelasan: 'Tidak ada ruang yang cukup untuk menyimpan aplikasi di perangkat ini.',
    saran: 'Hapus foto, video, atau aplikasi yang tidak dipakai, lalu tekan Coba lagi. Jangan hapus data browser.'
  };
  if (!navigator.onLine) return SEBAB_INTERNET_PUTUS;
  const mulai = Date.now();
  let status = 0;
  try {
    const batal = new AbortController();
    const t = setTimeout(() => batal.abort(), 15000);
    status = (await fetch('/sw.js', { cache: 'no-store', signal: batal.signal })).status;
    clearTimeout(t);
  } catch (e) { /* server tidak terjangkau */ }
  if (status === 0) return {
    judul: 'Server tidak terjangkau',
    penjelasan: 'Perangkat tersambung ke jaringan, tetapi server aplikasi tidak bisa dihubungi. Mungkin sinyal lemah atau kuota data habis.',
    saran: 'Pindah ke Wi-Fi atau tempat dengan sinyal lebih baik. Dicoba lagi otomatis.'
  };
  if (status >= 400) return {
    judul: 'Server aplikasi bermasalah',
    penjelasan: `Server menjawab dengan kode ${status}. Ini bukan kesalahan perangkat Anda.`,
    saran: 'Tunggu beberapa menit. Kalau tetap muncul, laporkan kode ini kepada pengelola aplikasi.'
  };
  // Server terjangkau. Kalau tidak satu file pun tersimpan, yang menolak adalah browsernya.
  if (keadaan.selesai === 0 && !/Gagal menyimpan|fetch|abort|timeout/i.test(pesanGagal)) return SEBAB_BROWSER;
  return {
    judul: Date.now() - mulai > 4000 ? 'Internet terlalu lambat' : 'Unduhan aplikasi terputus',
    penjelasan: keadaan.total > 0
      ? `Baru ${keadaan.selesai} dari ${keadaan.total} file aplikasi yang tersimpan karena unduhannya terputus.`
      : 'Unduhan file aplikasi terputus sebelum selesai.',
    saran: 'Biarkan aplikasi terbuka, sebaiknya dengan Wi-Fi. File yang kurang diunduh lagi otomatis.'
  };
}

async function gagal(pesan: string): Promise<void> {
  if (keadaan.status === 'siap' || !berjalan || memeriksa) return;
  memeriksa = true;
  if (timerDiam) clearTimeout(timerDiam);
  console.error('[Offline] File aplikasi belum tersimpan:', pesan);
  const sebab = await cariSebab(pesan);
  memeriksa = false;
  berjalan = false;
  if (ambilSimpananAplikasi().status === 'siap') return; // selesai terpasang saat diperiksa
  ubah({ status: 'gagal', sebab });
  if (timerUlang) clearTimeout(timerUlang);
  timerUlang = setTimeout(() => pasangSimpananAplikasi(), JEDA_ULANG_MS[Math.min(percobaan++, JEDA_ULANG_MS.length - 1)]);
}

function jagaDiam(): void {
  if (timerDiam) clearTimeout(timerDiam);
  timerDiam = setTimeout(() => gagal('Tidak ada kemajuan, internet lambat'), BATAS_DIAM_MS);
}

/** Pasang (atau coba lagi) penyimpan file aplikasi. Aman dipanggil berulang. */
export async function pasangSimpananAplikasi(ditekan = false): Promise<void> {
  if (berjalan || keadaan.status === 'siap') return;
  if (timerUlang) { clearTimeout(timerUlang); timerUlang = null; }
  if (!('serviceWorker' in navigator)) {
    ubah({ status: 'gagal', sebab: SEBAB_BROWSER });
    return;
  }
  berjalan = true;
  pesanGagal = '';
  // Status 'gagal' dipertahankan sampai ada kemajuan, supaya penanda tidak berkedip tiap percobaan ulang.
  ubah({ selesai: 0, total: 0, ...(ditekan ? { status: 'memasang' as const } : {}) });
  jagaDiam();
  try {
    const registrasi = await navigator.serviceWorker.register('/sw.js');
    if (registrasi.active) {
      // Sudah terpasang sebelumnya. Cek versi terbaru di latar belakang tanpa memaksa muat ulang,
      // supaya formulir yang sedang diisi tidak hilang.
      registrasi.update().catch(() => {});
      return;
    }
    const pekerja = registrasi.installing || registrasi.waiting;
    const periksa = () => { if (pekerja?.state === 'redundant') gagal(pesanGagal || 'Pemasangan batal'); };
    pekerja?.addEventListener('statechange', () => setTimeout(periksa, 200)); // beri waktu pesan alasan tiba
    periksa();
  } catch (e: any) {
    gagal(`${e?.name || ''} ${e?.message || e}`);
  }
}

export function mulaiSimpananAplikasi(): void {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready.then(() => {
      if (timerDiam) clearTimeout(timerDiam);
      if (timerUlang) clearTimeout(timerUlang);
      berjalan = false;
      ubah({ status: 'siap', sebab: null });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', event => {
      const pesan = event.data;
      if (pesan?.jenis === 'simpan-maju' && keadaan.status !== 'siap') {
        if (!memeriksa) ubah({ status: 'memasang' });
        ubah({ selesai: pesan.selesai, total: pesan.total });
        jagaDiam();
      } else if (pesan?.jenis === 'simpan-gagal') pesanGagal = String(pesan.pesan || '');
    });
    navigator.serviceWorker.startMessages();
  }
  window.addEventListener('online', () => pasangSimpananAplikasi());
  // Setelah halaman selesai dimuat, supaya tidak berebut internet dengan tampilan awal.
  if (document.readyState === 'complete') pasangSimpananAplikasi();
  else {
    window.addEventListener('load', () => pasangSimpananAplikasi());
    setTimeout(() => pasangSimpananAplikasi(), 10000);
  }
}
