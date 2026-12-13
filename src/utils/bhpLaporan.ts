import { BarangHabisPakai, PengambilanBHP, PenambahanBHP } from '../types';

// Perhitungan laporan mutasi persediaan BHP per semester.
//
// Aturan tahun (permintaan Wakasek Sarpras):
// - Setiap pembelian WAJIB punya tahun; tanggal boleh kosong.
// - Laporan mengikuti TAHUN yang diisi. Barang yang dicatat tahun 2027 tidak masuk laporan 2026
//   walaupun sudah dibeli/diisi lebih dulu.
// - Pembelian tanpa tanggal (atau tanggalnya di luar tahun yang diisi) dianggap masuk awal
//   Semester 1 tahun tersebut (1 Januari).
// - Pengambilan yang tercatat SEBELUM barangnya "masuk" menurut aturan di atas ikut dilaporkan
//   bersama pembeliannya, supaya laporan tahun itu lengkap (masuk & keluar).
// - Barang lama yang sudah dikosongkan (stok 0, batas minimum 0) tidak dihitung pada laporan
//   mulai tahun 2026 kecuali diminta ("sertakan stok lama").

export const TAHUN_MULAI_PENGELOLAAN = 2026;

export const tahunBhp = (item: BarangHabisPakai): number => {
  if (item.tahunPembelian && item.tahunPembelian > 1900) return item.tahunPembelian;
  const m = /^BHP-(\d{4})-/.exec(item.id || '');
  if (m) return Number(m[1]);
  if (item.tanggalPembelian) return Number(item.tanggalPembelian.slice(0, 4));
  return new Date().getFullYear();
};

export const isStokLama = (item: BarangHabisPakai) => item.stokMinimum === 0 && item.stokSekarang === 0;

/** Tanggal efektif sebuah pembelian untuk laporan (YYYY-MM-DD). */
export const tanggalEfektifMasuk = (tahun: number, tanggal?: string): string => {
  if (tanggal && /^\d{4}-\d{2}-\d{2}$/.test(tanggal) && Number(tanggal.slice(0, 4)) === tahun) return tanggal;
  return `${tahun}-01-01`;
};

export const daftarTahunPilihan = (dariData: number[] = [], ke_depan = 5): number[] => {
  const now = new Date().getFullYear();
  const min = Math.min(2015, ...dariData.filter(y => y > 1900));
  const max = Math.max(now + ke_depan, ...dariData);
  const out: number[] = [];
  for (let y = max; y >= min; y--) out.push(y);
  return out;
};

export interface PeriodeSemester { tahun: number; semester: 1 | 2; mulai: string; akhir: string; label: string; }

export const periodeSemester = (tahun: number, semester: 1 | 2): PeriodeSemester => ({
  tahun,
  semester,
  mulai: semester === 1 ? `${tahun}-01-01` : `${tahun}-07-01`,
  akhir: semester === 1 ? `${tahun}-06-30` : `${tahun}-12-31`,
  label: `Semester ${semester === 1 ? '1 (Januari - Juni)' : '2 (Juli - Desember)'} Tahun ${tahun}`
});

export interface BarisMasuk { tanggal: string; tanggalAsli?: string; tahun: number; bhp: BarangHabisPakai; jumlah: number; sumberDana?: string; hargaSatuan?: number; keterangan?: string; jenis: 'Pembelian awal' | 'Tambah stok'; tanpaTanggal: boolean; }
export interface BarisKeluar { tanggal: string; tanggalAsli: string; log: PengambilanBHP; bhp: BarangHabisPakai; }
export interface BarisMutasi { bhp: BarangHabisPakai; tahun: number; saldoAwal: number; masuk: number; keluar: number; saldoAkhir: number; tanpaTanggal: boolean; stokLama: boolean; }

export interface HasilLaporan {
  periode: PeriodeSemester;
  baris: BarisMutasi[];
  masuk: BarisMasuk[];
  keluar: BarisKeluar[];
}

export function hitungLaporanSemester(
  bhp: BarangHabisPakai[],
  pengambilan: PengambilanBHP[],
  penambahan: PenambahanBHP[],
  tahun: number,
  semester: 1 | 2,
  sertakanStokLama = false
): HasilLaporan {
  const periode = periodeSemester(tahun, semester);
  const dalam = (t: string) => t >= periode.mulai && t <= periode.akhir;
  const masukSemua: BarisMasuk[] = [];
  const keluarSemua: BarisKeluar[] = [];
  const baris: BarisMutasi[] = [];

  for (const item of bhp) {
    const thn = tahunBhp(item);
    const lama = isStokLama(item);
    const events: BarisMasuk[] = [{
      tanggal: tanggalEfektifMasuk(thn, item.tanggalPembelian),
      tanggalAsli: item.tanggalPembelian,
      tahun: thn,
      bhp: item,
      jumlah: Number(item.stokAwal) || 0,
      sumberDana: item.sumberDana,
      keterangan: item.catatan,
      jenis: 'Pembelian awal',
      tanpaTanggal: !item.tanggalPembelian
    }];
    for (const p of penambahan.filter(x => x.bhpId === item.id)) {
      events.push({
        tanggal: tanggalEfektifMasuk(p.tahunPembelian, p.tanggalPembelian),
        tanggalAsli: p.tanggalPembelian,
        tahun: p.tahunPembelian,
        bhp: item,
        jumlah: Number(p.jumlah) || 0,
        sumberDana: p.sumberDana,
        hargaSatuan: p.hargaSatuan,
        keterangan: p.keterangan,
        jenis: 'Tambah stok',
        tanpaTanggal: !p.tanggalPembelian
      });
    }
    const awalMasuk = events.reduce((min, e) => (e.tanggal < min ? e.tanggal : min), events[0].tanggal);
    const keluar: BarisKeluar[] = pengambilan
      .filter(l => l.bhpId === item.id && l.tanggalAmbil)
      .map(l => {
        const asli = String(l.tanggalAmbil).slice(0, 10);
        return { tanggal: asli < awalMasuk ? awalMasuk : asli, tanggalAsli: asli, log: l, bhp: item };
      });

    // Stok lama yang sudah dikosongkan: mulai 2026 dianggap 0 dan tidak dilaporkan,
    // kecuali diminta. Laporan tahun-tahun sebelumnya tetap dihitung dari riwayatnya.
    if (lama && tahun >= TAHUN_MULAI_PENGELOLAAN) {
      if (sertakanStokLama) baris.push({ bhp: item, tahun: thn, saldoAwal: 0, masuk: 0, keluar: 0, saldoAkhir: 0, tanpaTanggal: !item.tanggalPembelian, stokLama: true });
      continue;
    }

    const sebelum = (t: string) => t < periode.mulai;
    const saldoAwal = events.filter(e => sebelum(e.tanggal)).reduce((s, e) => s + e.jumlah, 0)
      - keluar.filter(k => sebelum(k.tanggal)).reduce((s, k) => s + (Number(k.log.jumlahDiambil) || 0), 0);
    const masukP = events.filter(e => dalam(e.tanggal));
    const keluarP = keluar.filter(k => dalam(k.tanggal));
    const masuk = masukP.reduce((s, e) => s + e.jumlah, 0);
    const kel = keluarP.reduce((s, k) => s + (Number(k.log.jumlahDiambil) || 0), 0);
    if (awalMasuk > periode.akhir) continue; // belum "dibeli" menurut tahun laporan
    if (saldoAwal === 0 && masuk === 0 && kel === 0) continue;
    baris.push({
      bhp: item,
      tahun: thn,
      saldoAwal: Math.max(0, saldoAwal),
      masuk,
      keluar: kel,
      saldoAkhir: Math.max(0, saldoAwal + masuk - kel),
      tanpaTanggal: masukP.some(e => e.tanpaTanggal) || (saldoAwal > 0 && events.some(e => sebelum(e.tanggal) && e.tanpaTanggal)),
      stokLama: false
    });
    masukSemua.push(...masukP);
    keluarSemua.push(...keluarP);
  }

  baris.sort((a, b) => a.tahun - b.tahun || a.bhp.id.localeCompare(b.bhp.id));
  masukSemua.sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  keluarSemua.sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  return { periode, baris, masuk: masukSemua, keluar: keluarSemua };
}

export const formatTanggal = (t?: string) => {
  if (!t) return '-';
  const d = new Date(`${t.slice(0, 10)}T00:00:00`);
  return isNaN(d.getTime()) ? t : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** Kunci semester "2026-1" / "2026-2" dari tanggal YYYY-MM-DD. */
export const kunciSemester = (tanggal: string): string => {
  const y = tanggal.slice(0, 4);
  const m = Number(tanggal.slice(5, 7));
  return `${y}-${m >= 7 ? 2 : 1}`;
};

export const labelSemester = (kunci: string): string => {
  const [y, s] = kunci.split('-');
  return `Semester ${s} ${y} (${s === '1' ? 'Jan - Jun' : 'Jul - Des'})`;
};

/** Semester-semester pembelian sebuah BHP (pembelian awal + semua tambah stok). */
export const semesterPembelian = (item: BarangHabisPakai, penambahan: PenambahanBHP[]): string[] => {
  const keys = [kunciSemester(tanggalEfektifMasuk(tahunBhp(item), item.tanggalPembelian))];
  for (const p of penambahan) {
    if (p.bhpId === item.id) keys.push(kunciSemester(tanggalEfektifMasuk(p.tahunPembelian, p.tanggalPembelian)));
  }
  return keys;
};

/** Daftar pilihan semester (terbaru dulu) dari kunci-kunci yang ada di data. */
export const urutSemester = (keys: string[]): string[] =>
  Array.from(new Set(keys)).sort((a, b) => b.localeCompare(a));
