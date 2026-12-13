// Golongan KIB dari kategori aset (termasuk kategori lama). Mengacu Permendagri 108/2016:
// mebel (meja, kursi, lemari) = Peralatan & Mesin (KIB B), bukan KIB E.
export const golonganKib = (kategori?: string): 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | '?' => {
  const k = kategori || '';
  const m = /^KIB ([A-F])/.exec(k);
  if (m) return m[1] as 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  if (k.startsWith('Sarana (Bahan')) return 'E'; // sama seperti getActiveKib di form aset
  if (k.startsWith('Sarana') || k.startsWith('Perlengkapan')) return 'B';
  if (k.startsWith('Prasarana')) return 'C';
  return '?';
};

/** Tanah (A), gedung (C), jalan/jaringan (D) tidak "berada di dalam ruang" - jangan ikut KIR / hitungan per ruang. */
export const adaDiRuang = (kategori?: string): boolean => !['A', 'C', 'D'].includes(golonganKib(kategori));
