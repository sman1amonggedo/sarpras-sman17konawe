// Penghitung perubahan yang belum sampai ke server (untuk indikator di header).
//
// Antrean sesungguhnya disimpan oleh SDK Firestore di IndexedDB (lihat store.ts) dan otomatis
// terkirim begitu online. Modul ini hanya mencatat di memori berapa penulisan yang masih
// menunggu balasan server, supaya operator bisa melihatnya.

export interface PendingSyncItem {
  id: string;
  label: string;
  createdAt: string;
}

type Listener = () => void;
const listeners = new Set<Listener>();
const pending = new Map<number, PendingSyncItem>();
let seq = 0;

function notify(): void {
  listeners.forEach(l => {
    try { l(); } catch (e) { /* satu listener error tidak boleh mengganggu yang lain */ }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
}

/** Berlangganan perubahan jumlah data yang menunggu. Kembalikan fungsi untuk berhenti. */
export function subscribeSyncQueue(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Catat satu penulisan yang sedang menunggu server. Panggil fungsi hasilnya saat selesai. */
export function trackWrite(label: string): (ok: boolean) => void {
  const key = ++seq;
  pending.set(key, { id: String(key), label, createdAt: new Date().toISOString() });
  notify();
  return () => {
    if (pending.delete(key)) notify();
  };
}

export function getPendingSyncQueue(): PendingSyncItem[] {
  return Array.from(pending.values());
}

export function getPendingSyncCount(): number {
  return pending.size;
}

/** true saat ada data menunggu dan perangkat online (SDK sedang mencoba mengirim). */
export function isSyncQueueFlushing(): boolean {
  return pending.size > 0 && (typeof navigator === 'undefined' || navigator.onLine !== false);
}
