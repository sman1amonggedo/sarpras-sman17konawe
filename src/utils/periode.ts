// Tahun, tahun ajaran, dan semester menurut tanggal perangkat, untuk cetakan dan nomor transaksi.
// Tahun ajaran berganti setiap Juli: Juli-Desember = Ganjil, Januari-Juni = Genap.
// (Laporan BHP memakai semester tahun anggaran yang berbeda, lihat utils/bhpLaporan.ts.)

export const tahunIni = (d: Date = new Date()): string => String(d.getFullYear());

export const tahunAjaran = (d: Date = new Date()): string => {
  const awal = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1;
  return `${awal}/${awal + 1}`;
};

export const semesterSekolah = (d: Date = new Date()): 'Ganjil' | 'Genap' => (d.getMonth() >= 6 ? 'Ganjil' : 'Genap');

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export const namaBulan = (d: Date = new Date()): string => NAMA_BULAN[d.getMonth()];

export const bulanTahun = (d: Date = new Date()): string => `${namaBulan(d)} ${d.getFullYear()}`;
