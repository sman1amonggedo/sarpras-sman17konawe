import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { X, FileText, FileSpreadsheet, Info } from 'lucide-react';
import { BarangHabisPakai, PengambilanBHP, PenambahanBHP, PengaturanSekolah } from '../types';
import { SULTRA_LOGO_BASE64, SCHOOL_LOGO_BASE64 } from '../assets/logoBase64';
import { hitungLaporanSemester, daftarTahunPilihan, tahunBhp, formatTanggal, HasilLaporan } from '../utils/bhpLaporan';

interface Props {
  bhp: BarangHabisPakai[];
  pengambilanBhp: PengambilanBHP[];
  penambahanBhp: PenambahanBHP[];
  pengaturan: PengaturanSekolah;
  onClose: () => void;
}

const fmtRp = (n?: number) => (n ? `Rp ${Number(n).toLocaleString('id-ID')}` : '-');

export default function BhpLaporanSemester({ bhp, pengambilanBhp, penambahanBhp, pengaturan, onClose }: Props) {
  const now = new Date();
  const [tahun, setTahun] = useState<number>(now.getFullYear());
  const [semester, setSemester] = useState<1 | 2>(now.getMonth() < 6 ? 1 : 2);
  const [sertakanLama, setSertakanLama] = useState(false);

  const tahunOpsi = useMemo(
    () => daftarTahunPilihan([...bhp.map(tahunBhp), ...penambahanBhp.map(p => p.tahunPembelian)]),
    [bhp, penambahanBhp]
  );
  const hasil = useMemo(
    () => hitungLaporanSemester(bhp, pengambilanBhp, penambahanBhp, tahun, semester, sertakanLama),
    [bhp, pengambilanBhp, penambahanBhp, tahun, semester, sertakanLama]
  );
  const habis = hasil.baris.filter(b => !b.stokLama && b.saldoAkhir === 0).length;
  const adaTanpaTanggal = hasil.baris.some(b => b.tanpaTanggal);
  const namaFile = `LAPORAN_BHP_SEMESTER_${semester}_${tahun}`;
  const namaSekolah = pengaturan.namaSekolah || 'SMA Negeri 17 Konawe';

  const barisTabel = (h: HasilLaporan) => h.baris.map((b, i) => [
    i + 1,
    b.bhp.id,
    b.bhp.nama + (b.tanpaTanggal ? ' *' : '') + (b.stokLama ? ' (stok lama)' : ''),
    b.tahun,
    b.bhp.satuan,
    b.saldoAwal,
    b.masuk,
    b.keluar,
    b.saldoAkhir
  ]);

  const exportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const W = 297;
    try {
      doc.addImage(SULTRA_LOGO_BASE64, 'PNG', 15, 10, 18, 18);
      const logo = pengaturan.logoUrl && pengaturan.logoUrl.startsWith('data:image') ? pengaturan.logoUrl : SCHOOL_LOGO_BASE64;
      doc.addImage(logo, 'PNG', W - 33, 10, 18, 18);
    } catch (e) { /* logo opsional */ }
    doc.setFont('times', 'bold'); doc.setFontSize(13);
    doc.text('PEMERINTAH PROVINSI SULAWESI TENGGARA', W / 2, 14, { align: 'center' });
    doc.text('DINAS PENDIDIKAN DAN KEBUDAYAAN', W / 2, 20, { align: 'center' });
    doc.setFontSize(15); doc.text(namaSekolah.toUpperCase(), W / 2, 27, { align: 'center' });
    doc.setFont('times', 'normal'); doc.setFontSize(9.5);
    doc.text(`NPSN: ${pengaturan.npsn || '-'} | Alamat: ${pengaturan.alamat || '-'}`, W / 2, 32.5, { align: 'center' });
    doc.setLineWidth(0.8); doc.line(15, 35, W - 15, 35); doc.setLineWidth(0.2); doc.line(15, 36.3, W - 15, 36.3);

    doc.setFont('times', 'bold'); doc.setFontSize(12);
    doc.text('LAPORAN MUTASI PERSEDIAAN BARANG HABIS PAKAI (BHP)', W / 2, 44, { align: 'center' });
    doc.text(hasil.periode.label.toUpperCase(), W / 2, 50, { align: 'center' });

    autoTable(doc, {
      startY: 55,
      head: [['No', 'Kode', 'Nama Barang', 'Tahun Beli', 'Satuan', 'Saldo Awal', 'Masuk', 'Keluar', 'Saldo Akhir']],
      body: hasil.baris.length ? barisTabel(hasil) : [['-', '-', 'Tidak ada persediaan BHP pada periode ini.', '-', '-', '-', '-', '-', '-']],
      styles: { font: 'times', fontSize: 8.5, cellPadding: 1.4 },
      headStyles: { fillColor: [79, 70, 229], halign: 'center' },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center' }, 1: { cellWidth: 26, halign: 'center' }, 3: { cellWidth: 18, halign: 'center' },
        4: { cellWidth: 18, halign: 'center' }, 5: { cellWidth: 20, halign: 'center' }, 6: { cellWidth: 18, halign: 'center' },
        7: { cellWidth: 18, halign: 'center' }, 8: { cellWidth: 20, halign: 'center' }
      }
    });
    let y = (doc as any).lastAutoTable.finalY + 5;
    doc.setFont('times', 'normal'); doc.setFontSize(9);
    doc.text(`Rekap: ${hasil.baris.length} jenis barang | ${hasil.masuk.length} transaksi masuk | ${hasil.keluar.length} transaksi keluar | ${habis} jenis barang habis di akhir periode.`, 15, y);
    if (adaTanpaTanggal) { y += 4.5; doc.setFont('times', 'italic'); doc.text('* Tanggal pembelian tidak diketahui - dicatat masuk pada awal Semester 1 tahun pembeliannya.', 15, y); }

    doc.setFont('times', 'bold'); doc.setFontSize(10);
    y += 9; doc.text('RINCIAN BARANG MASUK (PEMBELIAN)', 15, y);
    autoTable(doc, {
      startY: y + 2,
      head: [['No', 'Tanggal', 'Nama Barang', 'Jenis', 'Jumlah', 'Sumber Dana', 'Harga Satuan', 'Keterangan']],
      body: hasil.masuk.length ? hasil.masuk.map((m, i) => [
        i + 1, m.tanggalAsli ? formatTanggal(m.tanggalAsli) : `Tahun ${m.tahun} *`, m.bhp.nama, m.jenis,
        `${m.jumlah} ${m.bhp.satuan}`, m.sumberDana || '-', fmtRp(m.hargaSatuan), m.jenis === 'Tambah stok' ? (m.keterangan || '-') : '-'
      ]) : [['-', '-', 'Tidak ada barang masuk pada periode ini.', '-', '-', '-', '-', '-']],
      styles: { font: 'times', fontSize: 8, cellPadding: 1.2 },
      headStyles: { fillColor: [5, 150, 105], halign: 'center' },
      columnStyles: { 0: { cellWidth: 9, halign: 'center' }, 1: { cellWidth: 26 }, 4: { cellWidth: 24, halign: 'center' } }
    });
    y = (doc as any).lastAutoTable.finalY + 8;
    doc.setFont('times', 'bold'); doc.setFontSize(10);
    if (y > 185) { doc.addPage(); y = 20; }
    doc.text('RINCIAN BARANG KELUAR (PENGAMBILAN)', 15, y);
    autoTable(doc, {
      startY: y + 2,
      head: [['No', 'Tanggal Ambil', 'Nama Barang', 'Penerima', 'Jabatan', 'Jumlah', 'Keperluan']],
      body: hasil.keluar.length ? hasil.keluar.map((k, i) => [
        i + 1, formatTanggal(k.tanggalAsli), k.bhp.nama, k.log.namaPenerima, k.log.jabatanPenerima,
        `${k.log.jumlahDiambil} ${k.log.satuan || k.bhp.satuan}`, k.log.keterangan || '-'
      ]) : [['-', '-', 'Tidak ada barang keluar pada periode ini.', '-', '-', '-', '-']],
      styles: { font: 'times', fontSize: 8, cellPadding: 1.2 },
      headStyles: { fillColor: [30, 41, 59], halign: 'center' },
      columnStyles: { 0: { cellWidth: 9, halign: 'center' }, 1: { cellWidth: 26 }, 5: { cellWidth: 24, halign: 'center' } }
    });

    y = (doc as any).lastAutoTable.finalY + 12;
    if (y > 165) { doc.addPage(); y = 25; }
    doc.setFont('times', 'normal'); doc.setFontSize(10);
    doc.text('Mengetahui,', 25, y);
    doc.text(`Kepala ${namaSekolah}`, 25, y + 5);
    doc.text(`${pengaturan.lokasiTandaTangan || 'Amonggedo'}, ....................................`, W - 100, y);
    doc.text('Wakasek Sarana dan Prasarana,', W - 100, y + 5);
    const sy = y + 25;
    doc.setFont('times', 'bold');
    doc.text(pengaturan.kepalaSekolah || '....................................', 25, sy);
    doc.text(pengaturan.namaPetugasSarpras || '....................................', W - 100, sy);
    doc.setFont('times', 'normal');
    doc.text(`NIP. ${pengaturan.nipKepalaSekolah || '-'}`, 25, sy + 5);
    doc.text(`NIP. ${pengaturan.nipPetugasSarpras || '-'}`, W - 100, sy + 5);
    doc.save(`${namaFile}.pdf`);
  };

  const exportExcel = async () => {
    const wb = new ExcelJS.Workbook();
    const tebal = { bold: true };
    const garis: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    const sheet = (nama: string, judul: string, header: string[], rows: (string | number)[][], lebar: number[]) => {
      const ws = wb.addWorksheet(nama);
      ws.addRow([namaSekolah.toUpperCase()]).font = tebal;
      ws.addRow([judul]).font = tebal;
      ws.addRow([hasil.periode.label]).font = tebal;
      ws.addRow([]);
      const h = ws.addRow(header);
      h.font = tebal;
      h.eachCell(c => { c.border = garis; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
      rows.forEach(r => ws.addRow(r).eachCell(c => { c.border = garis; }));
      lebar.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      return ws;
    };
    const ws1 = sheet('Mutasi Persediaan', 'LAPORAN MUTASI PERSEDIAAN BARANG HABIS PAKAI (BHP)',
      ['No', 'Kode', 'Nama Barang', 'Tahun Beli', 'Satuan', 'Saldo Awal', 'Masuk', 'Keluar', 'Saldo Akhir'],
      barisTabel(hasil) as (string | number)[][], [6, 16, 48, 11, 11, 12, 10, 10, 12]);
    ws1.addRow([]);
    ws1.addRow([`Rekap: ${hasil.baris.length} jenis barang, ${hasil.masuk.length} transaksi masuk, ${hasil.keluar.length} transaksi keluar, ${habis} jenis barang habis.`]);
    if (adaTanpaTanggal) ws1.addRow(['* Tanggal pembelian tidak diketahui - dicatat masuk pada awal Semester 1 tahun pembeliannya.']);
    sheet('Barang Masuk', 'RINCIAN BARANG MASUK (PEMBELIAN)',
      ['No', 'Tanggal', 'Tahun Beli', 'Kode', 'Nama Barang', 'Jenis', 'Jumlah', 'Satuan', 'Sumber Dana', 'Harga Satuan (Rp)', 'Keterangan'],
      hasil.masuk.map((m, i) => [i + 1, m.tanggalAsli || '(tidak diketahui)', m.tahun, m.bhp.id, m.bhp.nama, m.jenis, m.jumlah, m.bhp.satuan,
        m.sumberDana || '-', m.hargaSatuan || '', m.jenis === 'Tambah stok' ? (m.keterangan || '-') : '-']),
      [6, 16, 10, 16, 40, 14, 9, 10, 16, 16, 30]);
    sheet('Barang Keluar', 'RINCIAN BARANG KELUAR (PENGAMBILAN)',
      ['No', 'Tanggal Ambil', 'Kode', 'Nama Barang', 'Penerima', 'Jabatan', 'Jumlah', 'Satuan', 'Keperluan'],
      hasil.keluar.map((k, i) => [i + 1, k.tanggalAsli, k.bhp.id, k.bhp.nama, k.log.namaPenerima, k.log.jabatanPenerima,
        k.log.jumlahDiambil, k.log.satuan || k.bhp.satuan, k.log.keterangan || '-']),
      [6, 14, 16, 40, 26, 12, 9, 10, 40]);
    const buf = await wb.xlsx.writeBuffer();
    saveAs(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${namaFile}.xlsx`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2"><FileText size={16} className="text-indigo-600" /> Laporan BHP per Semester</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer" title="Tutup"><X size={16} /></button>
        </div>
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap gap-3 items-end">
            <label className="text-xs font-semibold text-slate-600">Semester
              <select value={semester} onChange={e => setSemester(Number(e.target.value) as 1 | 2)} className="block mt-1 px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold">
                <option value={1}>Semester 1 (Januari - Juni)</option>
                <option value={2}>Semester 2 (Juli - Desember)</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">Tahun
              <select value={tahun} onChange={e => setTahun(Number(e.target.value))} className="block mt-1 px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold">
                {tahunOpsi.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-600 pb-2 cursor-pointer">
              <input type="checkbox" checked={sertakanLama} onChange={e => setSertakanLama(e.target.checked)} />
              Sertakan stok lama (sebelum 2026, stok 0)
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            {[['Jenis barang', hasil.baris.length], ['Transaksi masuk', hasil.masuk.length], ['Transaksi keluar', hasil.keluar.length], ['Habis akhir periode', habis]].map(([l, v]) => (
              <div key={l as string} className="bg-slate-50 rounded-xl py-2.5"><div className="text-lg font-extrabold text-slate-800">{v}</div><div className="text-[10px] text-slate-500 font-semibold">{l}</div></div>
            ))}
          </div>

          <div className="border border-slate-100 rounded-xl overflow-x-auto max-h-72">
            <table className="w-full text-[11px]">
              <thead className="bg-slate-50 text-slate-500 sticky top-0">
                <tr>{['Nama Barang', 'Thn', 'Saldo Awal', 'Masuk', 'Keluar', 'Saldo Akhir'].map(h => <th key={h} className="px-2 py-1.5 text-left font-bold">{h}</th>)}</tr>
              </thead>
              <tbody>
                {hasil.baris.length === 0 && <tr><td colSpan={6} className="px-2 py-4 text-center text-slate-400">Tidak ada persediaan BHP pada periode ini.</td></tr>}
                {hasil.baris.map(b => (
                  <tr key={b.bhp.id} className="border-t border-slate-50">
                    <td className="px-2 py-1">{b.bhp.nama}{b.tanpaTanggal ? ' *' : ''}{b.stokLama ? ' (stok lama)' : ''}</td>
                    <td className="px-2 py-1">{b.tahun}</td>
                    <td className="px-2 py-1">{b.saldoAwal}</td>
                    <td className="px-2 py-1 text-emerald-600 font-bold">{b.masuk || ''}</td>
                    <td className="px-2 py-1 text-rose-600 font-bold">{b.keluar || ''}</td>
                    <td className="px-2 py-1 font-bold">{b.saldoAkhir} <span className="text-slate-400 font-normal">{b.bhp.satuan}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-slate-500 flex gap-1.5"><Info size={12} className="shrink-0 mt-0.5" />
            Laporan mengikuti tahun pembelian yang diisi. * = tanggal beli tidak diketahui, dicatat masuk awal Semester 1 tahun tersebut.
          </p>

          <div className="flex flex-wrap justify-end gap-2">
            <button onClick={exportExcel} className="py-2 px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl flex items-center gap-2 cursor-pointer"><FileSpreadsheet size={14} /> Unduh Excel</button>
            <button onClick={exportPdf} className="py-2 px-4 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl flex items-center gap-2 cursor-pointer"><FileText size={14} /> Unduh PDF</button>
          </div>
        </div>
      </div>
    </div>
  );
}
