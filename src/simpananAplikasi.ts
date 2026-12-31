// Memasang service worker (penyimpan file aplikasi supaya bisa dibuka tanpa internet) dan memberi tahu
// UI keadaannya. Kalau pemasangan gagal, dicoba lagi sendiri tanpa perlu membuka ulang aplikasi.

export interface SimpananAplikasi {
  status: 'memasang' | 'siap' | 'gagal';
  selesai: number;
  total: number;
  alasan: string; // singkat, tampil di penanda saat gagal
}

let keadaan: SimpananAplikasi = { status: 'memasang', selesai: 0, total: 0, alasan: '' };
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
let pesanGagal = ''; // dari service worker
let timerUlang: ReturnType<typeof setTimeout> | null = null;
let timerDiam: ReturnType<typeof setTimeout> | null = null;

function alasanDari(pesan: string): string {
  if (/quota/i.test(pesan)) return 'Penyimpanan perangkat penuh';
  if (/security|denied|insecure|not supported|blocked/i.test(pesan)) return 'Diblokir browser atau mode penyamaran';
  if (!navigator.onLine) return 'Internet terputus';
  return 'Internet terganggu';
}

function gagal(pesan: string): void {
  if (keadaan.status === 'siap') return;
  berjalan = false;
  if (timerDiam) clearTimeout(timerDiam);
  console.error('[Offline] File aplikasi belum tersimpan:', pesan);
  ubah({ status: 'gagal', alasan: alasanDari(pesan) });
  if (timerUlang) clearTimeout(timerUlang);
  timerUlang = setTimeout(pasangSimpananAplikasi, JEDA_ULANG_MS[Math.min(percobaan++, JEDA_ULANG_MS.length - 1)]);
}

function jagaDiam(): void {
  if (timerDiam) clearTimeout(timerDiam);
  timerDiam = setTimeout(() => gagal('Tidak ada kemajuan, internet lambat'), BATAS_DIAM_MS);
}

/** Pasang (atau coba lagi) penyimpan file aplikasi. Aman dipanggil berulang. */
export async function pasangSimpananAplikasi(): Promise<void> {
  if (berjalan || keadaan.status === 'siap') return;
  if (timerUlang) { clearTimeout(timerUlang); timerUlang = null; }
  if (!('serviceWorker' in navigator)) {
    ubah({ status: 'gagal', alasan: 'Browser ini tidak mendukung' });
    return;
  }
  berjalan = true;
  pesanGagal = '';
  ubah({ status: 'memasang', selesai: 0, total: 0, alasan: '' });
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
      ubah({ status: 'siap', alasan: '' });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', event => {
      const pesan = event.data;
      if (pesan?.jenis === 'simpan-maju' && keadaan.status === 'memasang') {
        ubah({ selesai: pesan.selesai, total: pesan.total });
        jagaDiam();
      } else if (pesan?.jenis === 'simpan-gagal') pesanGagal = String(pesan.pesan || '');
    });
    navigator.serviceWorker.startMessages();
  }
  window.addEventListener('online', pasangSimpananAplikasi);
  // Setelah halaman selesai dimuat, supaya tidak berebut internet dengan tampilan awal.
  if (document.readyState === 'complete') pasangSimpananAplikasi();
  else {
    window.addEventListener('load', pasangSimpananAplikasi);
    setTimeout(pasangSimpananAplikasi, 10000);
  }
}
