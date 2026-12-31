import { Aset } from '../types';
import { golonganKib } from './kib';

// Beberapa kolom KIB punya dua nama: nama isian di formulir dan nama yang dibaca laporan/CSV.
// Semua pasangannya ada di sini supaya apa yang diketik di formulir pasti ikut tercetak di laporan.
const PASANGAN: Record<string, [form: string, laporan: string][]> = {
  A: [['luasM2', 'luasTanahM2'], ['penggunaan', 'penggunaanTanah'], ['letakAlamat', 'letakAlamatTanah'],
      ['nomorSertifikat', 'nomorSertifikatTanah'], ['tanggalSertifikat', 'tanggalSertifikatTanah']],
  B: [['ukuran', 'ukuranCc']],
  C: [['bertingkat', 'kondisiBangunanTingkat'], ['beton', 'konstruksiBeton'], ['kondisiBangunan', 'kondisiFisikBangunan'],
      ['luasLantaiM2', 'luasBangunanM2'], ['kodeTanahKibA', 'kodeTanahGedung']],
  D: [['statusTanahGedung', 'statusTanahJaringan'], ['letakAlamat', 'lokasiJaringan'], ['luasM2', 'luasJaringanM2'],
      ['nomorDokumenJalan', 'nomorDokumenJaringan']],
  E: [['asalDaerahSeni', 'asalDaerahKesenian'], ['penciptaSeni', 'penciptaKesenian']],
  F: [['bertingkat', 'konstruksiKdp'], ['luasLantaiM2', 'luasKdpM2'], ['nilaiKontrakPembangunan', 'nilaiKontrakKdp'],
      ['persentaseFisikKdp', 'progressFisikPersen'], ['tanggalMulaiPembangunan', 'tanggalMulaiKdp'], ['lokasiKdp', 'letakAlamat']]
};

const kosong = (v: unknown) => v === undefined || v === null || v === '';

/** Samakan kedua nama kolom. Isian formulir didahulukan; yang kosong diisi dari pasangannya. */
export function samakanKolomKib<T extends Partial<Aset>>(aset: T): T {
  const pasangan = PASANGAN[golonganKib(aset.kategori)];
  if (!pasangan) return aset;
  const hasil: Record<string, any> = { ...aset };
  for (const [form, laporan] of pasangan) {
    const nilai = kosong(hasil[form]) ? hasil[laporan] : hasil[form];
    if (nilai === undefined) continue;
    hasil[form] = nilai;
    hasil[laporan] = nilai;
  }
  return hasil as T;
}

/** Saat menyimpan formulir: isian yang dikosongkan harus ikut kosong di laporan, bukan kembali ke nilai lama. */
export function kolomDariFormulir<T extends Partial<Aset>>(aset: T): T {
  const hasil: Record<string, any> = { ...aset };
  for (const [form, laporan] of PASANGAN[golonganKib(aset.kategori)] || []) {
    if (hasil[form] !== undefined) hasil[laporan] = hasil[form];
  }
  return hasil as T;
}

/** Data aset siap cetak. Luas & alamat gedung (KIB C) diambil dari tanah KIB A tempat gedung itu berdiri. */
export function asetUntukLaporan(aset: Aset, semua: Aset[]): Aset {
  const a = samakanKolomKib(aset);
  if (golonganKib(a.kategori) !== 'C') return a;
  const kode = a.kodeTanahKibA || a.kodeTanahGedung;
  const cari = kode ? semua.find(t => t.id === kode) : undefined;
  const tanah = cari && samakanKolomKib(cari);
  return { ...a, luasTanahM2: tanah?.luasTanahM2, lokasiGedung: a.lokasiGedung || tanah?.letakAlamatTanah };
}

/** Nomor urut dari ID berpola baku (XXX-2026-0123). ID lain (nomor seri, angka waktu) dianggap 0. */
export const urutanId = (id?: string): number => {
  const m = /^[A-Z]{3}-\d{4}-(\d{1,5})$/.exec(id || '');
  return m ? parseInt(m[1], 10) : 0;
};
