import React, { useEffect, useRef, useState } from 'react';
import { CloudOff, Loader2, CheckCircle2, WifiOff } from 'lucide-react';
import { getPendingSyncCount, isSyncQueueFlushing, subscribeSyncQueue } from '../syncQueue';
import { ambilSimpananAplikasi, dengarkanSimpananAplikasi, pasangSimpananAplikasi, Sebab, SEBAB_INTERNET_PUTUS } from '../simpananAplikasi';
import { getOfflineReadiness, retryFailedPhotos, subscribeStore } from '../store';

// Penyebab foto belum terunduh, dari kode error Firestore.
function sebabFoto(jumlah: number, kode: string): Sebab {
  if (!navigator.onLine) return SEBAB_INTERNET_PUTUS;
  if (kode === 'resource-exhausted') return {
    judul: 'Kuota harian server habis',
    penjelasan: `${jumlah} foto belum terunduh karena batas pemakaian gratis hari ini sudah tercapai. Data Anda aman.`,
    saran: 'Kuota dibuka lagi sekitar pukul 16.00 WITA. Setelah itu buka aplikasi dengan internet.'
  };
  if (kode === 'permission-denied') return {
    judul: 'Server menolak permintaan foto',
    penjelasan: `${jumlah} foto tidak diizinkan dibaca oleh server.`,
    saran: 'Laporkan pesan ini kepada pengelola aplikasi.'
  };
  return {
    judul: 'Unduhan foto terputus',
    penjelasan: `${jumlah} foto belum terunduh karena server data tidak menjawab. Mungkin sinyal lemah.`,
    saran: 'Biarkan aplikasi terbuka dengan internet yang baik. Dicoba lagi otomatis tiap menit.'
  };
}
const SEBAB_DATA_LAMA: Sebab = {
  judul: 'Server data belum menjawab',
  penjelasan: 'Data belum selesai dimuat setelah 45 detik. Biasanya karena internet lambat, atau kuota harian server habis.',
  saran: 'Periksa internet Anda. Kalau internet lancar, coba lagi setelah pukul 16.00 WITA saat kuota dibuka.'
};

// Penanda kuning + notifikasi penyebabnya. Notifikasi muncul sendiri sekali untuk tiap penyebab dan
// bisa dibuka lagi dengan menekan penandanya.
const sudahMuncul = new Set<string>();
const PenandaSebab: React.FC<{ teks: string; sebab: Sebab; cobaLagi: () => void }> = ({ teks, sebab, cobaLagi }) => {
  const [buka, setBuka] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Penanda dipasang dua kali (HP & laptop); hanya yang terlihat yang memunculkan notifikasi.
    if (!ref.current?.offsetParent || sudahMuncul.has(sebab.judul)) return;
    sudahMuncul.add(sebab.judul);
    setBuka(true);
  }, [sebab.judul]);
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        onClick={() => setBuka(!buka)}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 cursor-pointer text-left"
        title="Tekan untuk melihat penyebabnya"
      >
        <CloudOff size={13} className="shrink-0" />
        <span className="text-[10px] font-bold leading-tight">{teks}<br /><span className="font-medium">{sebab.judul}</span></span>
      </button>
      {buka && (
        <div role="alert" className="absolute z-50 right-0 top-full mt-2 w-72 max-w-[calc(100vw-2rem)] bg-white border border-amber-200 rounded-2xl shadow-xl p-4 space-y-2 text-xs text-slate-600 text-left">
          <p className="text-sm font-extrabold text-amber-800">{sebab.judul}</p>
          <p>{sebab.penjelasan}</p>
          <p><b className="text-slate-800">Yang bisa dilakukan:</b> {sebab.saran}</p>
          <div className="flex gap-2 pt-1">
            <button onClick={() => { sudahMuncul.delete(sebab.judul); setBuka(false); cobaLagi(); }} className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer">Coba lagi</button>
            <button onClick={() => setBuka(false)} className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer">Tutup</button>
          </div>
        </div>
      )}
    </div>
  );
};

// Indikator kecil di header: menampilkan berapa data yang masih tersimpan di perangkat ini dan
// belum sampai ke server (mis. karena koneksi terputus), lalu status "sedang mengirim" saat
// antrian itu dicoba dikirim ulang otomatis, dan tanda centang sesaat setelah berhasil. Juga
// menampilkan langsung "Anda sedang offline" begitu perangkat kehilangan koneksi - tidak perlu
// menunggu sampai ada percobaan simpan dulu supaya baru terlihat.
// Selalu terlihat di semua tab karena bisa terjadi di data mana pun.
// Kalau tidak ada yang perlu dikirim, yang tampil adalah kesiapan offline perangkat ini: persentase
// data & foto yang sudah terunduh, lalu "Siap offline" setelah semuanya lengkap.
export default function SyncStatusBadge() {
  const [count, setCount] = useState(getPendingSyncCount());
  const [flushing, setFlushing] = useState(isSyncQueueFlushing());
  const [justSynced, setJustSynced] = useState(false);
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const [siap, setSiap] = useState(getOfflineReadiness);
  const [aplikasi, setAplikasi] = useState(ambilSimpananAplikasi); // file aplikasi (service worker)
  const prevCountRef = useRef(count);
  const prevFlushingRef = useRef(flushing);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeSyncQueue(() => {
      const newCount = getPendingSyncCount();
      const newFlushing = isSyncQueueFlushing();

      // Baru selesai mengirim dan antrian jadi kosong -> tampilkan tanda centang beberapa detik
      if (newCount === 0 && prevCountRef.current > 0 && navigator.onLine !== false) {
        setJustSynced(true);
        if (flashTimer.current) clearTimeout(flashTimer.current);
        flashTimer.current = setTimeout(() => setJustSynced(false), 4000);
      }

      prevCountRef.current = newCount;
      prevFlushingRef.current = newFlushing;
      setCount(newCount);
      setFlushing(newFlushing);
    });
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      unsubscribe();
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      if (flashTimer.current) clearTimeout(flashTimer.current);
    };
  }, []);

  useEffect(() => {
    setSiap(getOfflineReadiness());
    const berhenti = subscribeStore(() => setSiap(getOfflineReadiness()));
    setAplikasi(ambilSimpananAplikasi());
    const berhentiAplikasi = dengarkanSimpananAplikasi(() => setAplikasi(ambilSimpananAplikasi()));
    return () => { berhenti(); berhentiAplikasi(); };
  }, []);

  const [dataLama, setDataLama] = useState(false); // data belum lengkap juga setelah 45 detik
  useEffect(() => {
    setDataLama(false);
    if (siap.dataLengkap || isOffline) return;
    const t = setTimeout(() => setDataLama(true), 45000);
    return () => clearTimeout(t);
  }, [siap.dataLengkap, isOffline]);

  const fotoKurang = siap.fotoTotal - siap.fotoSiap;

  if (isOffline) {
    return (
      <div
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-300 text-slate-600 shrink-0"
        title="Tidak ada koneksi internet. Anda tetap bisa bekerja seperti biasa - semua perubahan tersimpan aman di perangkat ini dan akan otomatis terkirim ke server begitu koneksi kembali."
      >
        <WifiOff size={13} />
        <span className="text-[10px] font-bold whitespace-nowrap">Offline{count > 0 ? ` - ${count} data menunggu` : siap.fotoGagal > 0 ? ` - ${siap.fotoGagal} foto belum terunduh` : ' - data tersimpan di HP'}</span>
      </div>
    );
  }

  if (flushing) {
    return (
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 shrink-0">
        <Loader2 size={13} className="animate-spin" />
        <span className="text-[10px] font-bold whitespace-nowrap">Mengirim{count > 0 ? ` ${count}` : ''} data...</span>
      </div>
    );
  }

  if (count > 0) {
    return (
      <div
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 shrink-0"
        title="Data ini tersimpan aman di perangkat ini dan akan otomatis terkirim ke server saat koneksi internet kembali."
      >
        <CloudOff size={13} />
        <span className="text-[10px] font-bold whitespace-nowrap">{count} data menunggu sinkron</span>
      </div>
    );
  }

  if (justSynced) {
    return (
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 shrink-0">
        <CheckCircle2 size={13} />
        <span className="text-[10px] font-bold whitespace-nowrap">Tersinkron ke server</span>
      </div>
    );
  }

  if (!siap.dataLengkap && dataLama) {
    return <PenandaSebab key="data" teks="Data belum lengkap" sebab={SEBAB_DATA_LAMA} cobaLagi={() => window.location.reload()} />;
  }

  if (siap.dataLengkap && fotoKurang > 0 && siap.fotoGagal === fotoKurang) {
    return <PenandaSebab key="foto" teks={`${fotoKurang} foto belum terunduh`} sebab={sebabFoto(fotoKurang, siap.kodeGagalFoto)} cobaLagi={retryFailedPhotos} />;
  }

  if (siap.dataLengkap && fotoKurang === 0 && aplikasi.status === 'gagal' && aplikasi.sebab) {
    return <PenandaSebab key="aplikasi" teks="Belum siap offline" sebab={aplikasi.sebab} cobaLagi={() => pasangSimpananAplikasi(true)} />;
  }

  if (!siap.dataLengkap || fotoKurang > 0 || aplikasi.status !== 'siap') {
    return (
      <div
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-700 shrink-0"
        title="Data dan foto sedang disimpan di perangkat ini supaya bisa dibuka tanpa internet. Biarkan aplikasi terbuka sampai muncul tulisan Siap offline."
      >
        <Loader2 size={13} className="animate-spin" />
        <span className="text-[10px] font-bold leading-tight whitespace-nowrap">
          Menyiapkan offline {Math.min(siap.persen, 99)}%<br />
          <span className="font-medium">{!siap.dataLengkap ? 'Memuat data' : fotoKurang > 0 ? `Foto ${siap.fotoSiap}/${siap.fotoTotal}` : `Menyimpan aplikasi${aplikasi.total ? ` ${aplikasi.selesai}/${aplikasi.total}` : ''}`}</span>
        </span>
      </div>
    );
  }

  return (
    <div
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 shrink-0"
      title={`Semua data dan ${siap.fotoTotal} foto sudah tersimpan di perangkat ini.${siap.fotoHilang > 0 ? ` ${siap.fotoHilang} foto lain tidak ditemukan di server.` : ''}`}
    >
      <CheckCircle2 size={13} />
      <span className="text-[10px] font-bold whitespace-nowrap">Siap offline</span>
    </div>
  );
}
