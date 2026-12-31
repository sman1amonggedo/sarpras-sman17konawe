import { Aset } from '../types';

// `hargaPerolehan` adalah harga TOTAL untuk semua unit di baris itu (sesuai data ARKAS),
// mis. 50 buku = Rp 1.670.000. Jangan dikalikan lagi dengan jumlah.
type Harga = Pick<Aset, 'hargaPerolehan' | 'jumlah'>;

export const hargaTotal = (a: Harga): number => Number(a.hargaPerolehan) || 0;

export const hargaPerUnit = (a: Harga): number => Math.round(hargaTotal(a) / (Number(a.jumlah) || 1));

/** Harga total untuk sisa unit, setelah sebagian unit dihapus/dimusnahkan. */
export const hargaSisa = (a: Harga, sisa: number): number | undefined => {
  const jumlah = Number(a.jumlah) || 1;
  if (!a.hargaPerolehan || sisa <= 0 || sisa >= jumlah) return a.hargaPerolehan;
  return Math.round((hargaTotal(a) * sisa) / jumlah);
};
