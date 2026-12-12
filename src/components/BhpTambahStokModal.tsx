import React, { useState } from 'react';
import { X, PackagePlus, Loader2 } from 'lucide-react';
import { BarangHabisPakai, PenambahanBHP } from '../types';
import { daftarTahunPilihan } from '../utils/bhpLaporan';

interface Props {
  item: BarangHabisPakai;
  existingIds: string[];
  onClose: () => void;
  onSave: (p: PenambahanBHP) => Promise<void>;
}

export default function BhpTambahStokModal({ item, existingIds, onClose, onSave }: Props) {
  const tahunIni = new Date().getFullYear();
  const [jumlah, setJumlah] = useState<number>(1);
  const [tahun, setTahun] = useState<number>(tahunIni);
  const [tanggal, setTanggal] = useState<string>('');
  const [sumberDana, setSumberDana] = useState<string>(item.sumberDana || '');
  const [harga, setHarga] = useState<string>('');
  const [keterangan, setKeterangan] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!jumlah || jumlah <= 0) { alert('Jumlah yang dibeli harus lebih dari 0.'); return; }
    if (!tahun) { alert('Tahun pembelian wajib diisi.'); return; }
    if (tanggal && Number(tanggal.slice(0, 4)) !== tahun &&
      !confirm(`Tanggal beli (${tanggal.slice(0, 4)}) berbeda dengan tahun yang dilaporkan (${tahun}).\nBarang ini akan masuk laporan tahun ${tahun}. Lanjutkan?`)) return;
    const seq = existingIds.reduce((max, id) => {
      const n = parseInt(id.split('-').pop() || '0', 10);
      return !isNaN(n) && n > max ? n : max;
    }, 0) + 1;
    const now = new Date().toISOString();
    setSaving(true);
    try {
      await onSave({
        id: `TBH-${tahun}-${String(seq).padStart(4, '0')}`,
        bhpId: item.id,
        namaBhp: item.nama,
        satuan: item.satuan,
        jumlah: Number(jumlah),
        tahunPembelian: tahun,
        ...(tanggal ? { tanggalPembelian: tanggal } : {}),
        ...(sumberDana.trim() ? { sumberDana: sumberDana.trim() } : {}),
        ...(Number(harga) > 0 ? { hargaSatuan: Number(harga) } : {}),
        ...(keterangan.trim() ? { keterangan: keterangan.trim() } : {}),
        createdAt: now,
        updatedAt: now
      });
      onClose();
    } catch (err) {
      alert('Gagal menyimpan tambah stok.');
    } finally {
      setSaving(false);
    }
  };

  const input = 'w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={onClose}>
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2"><PackagePlus size={16} className="text-emerald-600" /> Tambah Stok (Pembelian)</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer" title="Tutup"><X size={16} /></button>
        </div>
        <div className="p-5 space-y-3">
          <div className="bg-emerald-50 rounded-xl px-3 py-2 text-xs">
            <div className="font-extrabold text-slate-800">{item.nama}</div>
            <div className="text-slate-500">{item.id} · Stok sekarang: <strong>{item.stokSekarang} {item.satuan}</strong></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-slate-700">Jumlah dibeli *
              <input type="number" min={1} required value={jumlah} onChange={e => setJumlah(Number(e.target.value))} className={input} />
            </label>
            <label className="text-xs font-semibold text-slate-700">Tahun pembelian *
              <select required value={tahun} onChange={e => setTahun(Number(e.target.value))} className={input}>
                {daftarTahunPilihan([]).map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-700">Tanggal pembelian (opsional)
            <input type="date" value={tanggal} onChange={e => setTanggal(e.target.value)} className={input} />
            <span className="text-[10px] text-slate-400 font-normal">Kosongkan kalau tidak ada bukti tanggal - dicatat masuk awal Semester 1 tahun pembelian.</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-slate-700">Sumber dana (opsional)
              <input type="text" placeholder="BOSP Reguler, Komite..." value={sumberDana} onChange={e => setSumberDana(e.target.value)} className={input} />
            </label>
            <label className="text-xs font-semibold text-slate-700">Harga satuan Rp (opsional)
              <input type="number" min={0} value={harga} onChange={e => setHarga(e.target.value)} className={input} />
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-700">Keterangan / No. nota (opsional)
            <input type="text" value={keterangan} onChange={e => setKeterangan(e.target.value)} className={input} />
          </label>
          <p className="text-[11px] text-slate-500">Stok sesudah ditambah: <strong>{item.stokSekarang + (Number(jumlah) || 0)} {item.satuan}</strong></p>
        </div>
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-100">
          <button type="button" onClick={onClose} className="py-2 px-4 text-xs font-bold rounded-xl bg-slate-100 text-slate-600 cursor-pointer">Batal</button>
          <button type="submit" disabled={saving} className="py-2 px-4 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-2 cursor-pointer disabled:opacity-60">
            {saving && <Loader2 size={13} className="animate-spin" />} Simpan Tambah Stok
          </button>
        </div>
      </form>
    </div>
  );
}
