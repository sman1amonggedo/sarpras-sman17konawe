// Penyimpanan data utama aplikasi.
//
// Semua data (aset, peminjaman, dst) disimpan oleh SDK Firestore di IndexedDB perangkat
// (lihat persistentLocalCache di firebaseClient.ts) - BUKAN di localStorage lagi. Akibatnya:
// - Data tetap bisa dibuka & diubah saat offline (dibaca dari IndexedDB perangkat ini).
// - Perubahan offline diantre oleh SDK Firestore sendiri di IndexedDB, dan otomatis terkirim
//   begitu online - walaupun aplikasi sempat ditutup.
// - Tidak ada lagi unduh ulang seluruh data tiap 30 detik: listener onSnapshot hanya menerima
//   perubahan dari perangkat lain.
//
// Modul ini menyimpan salinan di memori (untuk dibaca sinkron oleh UI), memasang listener, dan
// memindahkan sisa data lama dari localStorage satu kali (lihat migrateLegacy*).
import {
  collection, doc, onSnapshot, query, orderBy, limit, setDoc, deleteDoc,
  getDocFromCache, getDocFromServer, waitForPendingWrites, Firestore
} from 'firebase/firestore';
import { getClientFirestore, isFirebaseClientConfigured } from './firebaseClient';
import { trackWrite, getPendingSyncCount } from './syncQueue';
import { PHOTO_COLLECTION, externalizePhotos, resolvePhotos, collectPhotoData, mapPhotoData } from './fotoRefs';

export const COLLECTIONS = {
  asets: 'asets',
  peminjamans: 'peminjamans',
  pemusnahans: 'pemusnahans',
  pemeliharaans: 'pemeliharaans',
  bhp: 'bhp',
  pengambilanBhp: 'pengambilan_bhp',
  penambahanBhp: 'penambahan_bhp',
  keluhan: 'keluhan',
  auditLogs: 'audit_logs'
} as const;
export type CollKey = keyof typeof COLLECTIONS;
const COLL_KEYS = Object.keys(COLLECTIONS) as CollKey[];

// Riwayat aktivitas hanya diambil 300 terbaru supaya tidak membengkak seiring waktu.
const AUDIT_LOG_LIMIT = 300;

// Kunci localStorage lama (sebelum pindah ke IndexedDB). Hanya dibaca untuk migrasi sekali jalan.
const LEGACY_KEYS: Record<CollKey, string> = {
  asets: 'esarpras_asets',
  peminjamans: 'esarpras_peminjamans',
  pemusnahans: 'esarpras_pemusnahans',
  pemeliharaans: 'esarpras_pemeliharaans',
  bhp: 'esarpras_bhp',
  pengambilanBhp: 'esarpras_pengambilan_bhp',
  penambahanBhp: 'esarpras_penambahan_bhp', // tidak pernah ada di localStorage; hanya pelengkap
  keluhan: 'esarpras_keluhan',
  auditLogs: 'esarpras_audit_logs'
};
const LEGACY_PENDING_QUEUE = 'esarpras_pending_sync';
const LEGACY_PENGATURAN = 'esarpras_pengaturan';
const LEGACY_INITIALIZED = 'esarpras_app_initialized';
// Daftar ruangan lokal tetap disimpan di localStorage (ukurannya kecil) HANYA sampai daftar resmi
// ada di server - supaya daftar yang benar di perangkat admin tidak hilang sebelum sempat dikirim.
export const KEY_MASTER_RUANGS_LOCAL = 'esarpras_master_ruangs';
export const KEY_MASTER_RUANGS_SHARED = 'esarpras_master_ruangs_shared';

function readLegacy<T = any>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}
function removeLegacy(key: string): void {
  try { localStorage.removeItem(key); } catch (e) { /* abaikan */ }
}

// ---------------------------------------------------------------------------------------------
// Data di memori
// ---------------------------------------------------------------------------------------------
const data = {} as Record<CollKey, any[]>;
const legacySeeded = new Set<CollKey>();
for (const key of COLL_KEYS) {
  // Isi awal dari localStorage lama (kalau masih ada), supaya saat pertama kali dibuka setelah
  // pembaruan ini dan sedang offline, data lama tetap tampil.
  const legacy = readLegacy<any[]>(LEGACY_KEYS[key]);
  if (Array.isArray(legacy) && legacy.length > 0) {
    data[key] = legacy.filter(x => x && x.id);
    legacySeeded.add(key);
  } else {
    data[key] = [];
  }
}
let pengaturanDoc: any = null;
let pengaturanFromServer = false;
let masterRuangsDoc: any[] | null = null;
let masterRuangsFromServer = false;

// ---------------------------------------------------------------------------------------------
// Foto terpisah (koleksi `fotos`, lihat fotoRefs.ts)
// ---------------------------------------------------------------------------------------------
// Koleksi yang datanya bisa berisi foto/berkas base64.
const PHOTO_COLLS = new Set<string>(['asets', 'peminjamans', 'pemusnahans', 'pemeliharaans', 'opname_2026', 'bhp', 'pengambilan_bhp', 'keluhan']);
const PHOTO_KEYS = new Set<CollKey>(['asets', 'peminjamans', 'pemusnahans', 'pemeliharaans', 'bhp', 'pengambilanBhp', 'keluhan']);
// Foto di atas ±370 KB dikecilkan lagi sebelum disimpan (batas 1 dokumen Firestore = 1 MB).
const MAX_PHOTO_CHARS = 500_000;

const photoCache = new Map<string, string>();
let photoVersion = 0;
const resolvedCache = new WeakMap<object, { v: number; r: any }>();
const photoQueue: string[] = [];
const photoQueued = new Set<string>();
const photoFailed = new Set<string>();
const photoMissing = new Set<string>(); // dokumen fotonya memang tidak ada di server
let photoErrorCode = ''; // kode error Firestore terakhir saat mengunduh foto
let photoRetryTimer: ReturnType<typeof setTimeout> | null = null;
let photoActive = 0;

if (typeof window !== 'undefined') {
  // Foto yang gagal dimuat saat offline dicoba lagi begitu online.
  window.addEventListener('online', retryFailedPhotos);
}

/** Coba lagi foto yang belum berhasil diunduh. */
export function retryFailedPhotos(): void {
  if (photoRetryTimer) { clearTimeout(photoRetryTimer); photoRetryTimer = null; }
  for (const id of Array.from(photoFailed)) if (!photoMissing.has(id)) photoFailed.delete(id);
  photoVersion++; // supaya resolveItem memeriksa ulang dan meminta foto yang kurang
  emit();
}

function requestPhoto(id: string): void {
  if (photoCache.has(id) || photoQueued.has(id) || photoFailed.has(id)) return;
  photoQueued.add(id);
  photoQueue.push(id);
  pumpPhotos();
}

function pumpPhotos(): void {
  while (photoActive < 4 && photoQueue.length > 0) {
    const id = photoQueue.shift()!;
    photoActive++;
    loadPhoto(id).finally(() => {
      photoActive--;
      photoQueued.delete(id);
      pumpPhotos();
    });
  }
}

// Dokumen foto tidak pernah berubah, jadi ambil dari cache perangkat dulu; server hanya kalau
// foto itu belum pernah diunduh di perangkat ini.
async function loadPhoto(id: string): Promise<void> {
  const db = getClientFirestore();
  if (!db) return;
  const ref = doc(db, PHOTO_COLLECTION, id);
  let value: string | undefined;
  try {
    const snap = await getDocFromCache(ref);
    if (snap.exists()) value = snap.data().data;
    else photoMissing.add(id); // server pernah menjawab bahwa foto ini tidak ada
  } catch (e) { /* belum ada di cache */ }
  if (!value && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const snap = await getDocFromServer(ref);
      if (snap.exists()) value = snap.data().data;
      else photoMissing.add(id);
    } catch (e) {
      photoErrorCode = (e as any)?.code || 'unavailable';
      console.warn(`[Store] Foto ${id} belum bisa dimuat:`, e);
    }
  }
  if (value) {
    photoMissing.delete(id);
    photoCache.set(id, value);
    photoVersion++;
    emit();
  } else {
    photoFailed.add(id);
    if (!photoMissing.has(id) && !photoRetryTimer) photoRetryTimer = setTimeout(retryFailedPhotos, 60000);
    emit();
  }
}

// ---------------------------------------------------------------------------------------------
// Kesiapan offline: seberapa banyak data & foto yang sudah tersimpan di perangkat ini
// ---------------------------------------------------------------------------------------------
const KEY_DATA_LENGKAP = 'esarpras_data_offline_lengkap';
const collFromServer = new Set<CollKey>();
let dataLengkap = false;
try { dataLengkap = localStorage.getItem(KEY_DATA_LENGKAP) === '1'; } catch (e) { /* abaikan */ }

function markFromServer(key: CollKey): void {
  collFromServer.add(key);
  if (dataLengkap || collFromServer.size < COLL_KEYS.length) return;
  dataLengkap = true;
  try { localStorage.setItem(KEY_DATA_LENGKAP, '1'); } catch (e) { /* abaikan */ }
}

const photoIdsCache = new WeakMap<object, string[]>();
function photoIdsOf(item: any): string[] {
  let ids = photoIdsCache.get(item);
  if (!ids) {
    const found: string[] = [];
    resolvePhotos(item, () => undefined, id => { found.push(id); });
    ids = found;
    photoIdsCache.set(item, ids);
  }
  return ids;
}

export interface OfflineReadiness {
  persen: number;
  dataLengkap: boolean;
  fotoTotal: number;
  fotoSiap: number;
  fotoGagal: number; // belum terunduh, dicoba lagi otomatis
  fotoHilang: number; // tidak ada di server, tidak dihitung dalam total
  kodeGagalFoto: string; // kode error Firestore, mis. 'resource-exhausted' = kuota harian habis
}

export function getOfflineReadiness(): OfflineReadiness {
  const ids = new Set<string>();
  PHOTO_KEYS.forEach(key => data[key].forEach(item => photoIdsOf(item).forEach(id => ids.add(id))));
  let fotoSiap = 0, fotoGagal = 0, fotoHilang = 0;
  ids.forEach(id => {
    if (photoCache.has(id)) fotoSiap++;
    else if (photoMissing.has(id)) fotoHilang++;
    else if (photoFailed.has(id)) fotoGagal++;
  });
  const fotoTotal = ids.size - fotoHilang;
  // Data 10%, foto 90%. Jumlah foto baru pasti setelah semua data dimuat.
  const persen = !dataLengkap
    ? Math.floor((collFromServer.size / COLL_KEYS.length) * 10)
    : fotoTotal === 0 ? 100 : 10 + Math.floor((fotoSiap / fotoTotal) * 90);
  return { persen, dataLengkap, fotoTotal, fotoSiap, fotoGagal, fotoHilang, kodeGagalFoto: photoErrorCode };
}

// Ganti penanda fotoref:<id> dengan isi fotonya (yang belum dimuat akan dimuat di latar belakang).
function resolveItem(item: any): any {
  if (!item || typeof item !== 'object') return item;
  const cached = resolvedCache.get(item);
  if (cached && cached.v === photoVersion) return cached.r;
  let touched = false;
  const resolved = resolvePhotos(
    item,
    id => { touched = true; return photoCache.get(id); },
    id => requestPhoto(id)
  );
  const result = touched ? resolved : item;
  resolvedCache.set(item, { v: photoVersion, r: result });
  return result;
}

async function compressDataUrl(dataUrl: string): Promise<string> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) return dataUrl;
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL('image/jpeg', 0.72);
    return out.length < dataUrl.length ? out : dataUrl;
  } catch (e) {
    return dataUrl;
  }
}

/**
 * Siapkan data sebelum disimpan: bersihkan undefined, kecilkan foto yang terlalu besar, lalu
 * pisahkan foto ke koleksi `fotos` (hanya foto yang belum pernah tersimpan).
 */
async function prepareForWrite(db: Firestore, collName: string, payload: any): Promise<{ clean: any; photoWrites: Promise<void>[] }> {
  let clean = JSON.parse(JSON.stringify(payload));
  if (!PHOTO_COLLS.has(collName)) return { clean, photoWrites: [] };

  const oversized = Array.from(new Set(collectPhotoData(clean).filter(s => s.length > MAX_PHOTO_CHARS)));
  if (oversized.length > 0) {
    const compressed = new Map<string, string>();
    for (const s of oversized) compressed.set(s, await compressDataUrl(s));
    clean = mapPhotoData(clean, s => compressed.get(s) ?? s);
  }

  const photoWrites: Promise<void>[] = [];
  clean = externalizePhotos(clean, (id, photo) => {
    if (photoCache.has(id)) return; // sudah tersimpan sebelumnya
    photoCache.set(id, photo);
    photoVersion++;
    photoWrites.push(setDoc(doc(db, PHOTO_COLLECTION, id), { data: photo, createdAt: new Date().toISOString() }));
  });
  return { clean, photoWrites };
}

export function getList<T = any>(key: CollKey): T[] {
  if (PHOTO_KEYS.has(key)) return data[key].map(resolveItem) as T[];
  return [...data[key]] as T[];
}
export function upsertLocal(key: CollKey, item: any, atFront = false): void {
  const list = data[key];
  const idx = list.findIndex(x => x && x.id === item.id);
  if (idx >= 0) list[idx] = item;
  else if (atFront) list.unshift(item);
  else list.push(item);
  emit();
}
export function removeLocal(key: CollKey, id: string): void {
  data[key] = data[key].filter(x => x && x.id !== id);
  emit();
}
export function getPengaturanDoc(): any { return pengaturanDoc; }
export function hasPengaturanFromServer(): boolean { return pengaturanFromServer; }
export function setPengaturanLocal(cfg: any): void { pengaturanDoc = cfg; emit(); }
export function getMasterRuangsDoc(): any[] | null { return masterRuangsDoc; }
export function setMasterRuangsLocal(list: any[]): void { masterRuangsDoc = list; emit(); }
export function isMasterRuangsOnServer(): boolean { return masterRuangsDoc !== null; }

// ---------------------------------------------------------------------------------------------
// Pemberitahuan perubahan ke UI (digabung 50 ms supaya tidak render berulang-ulang)
// ---------------------------------------------------------------------------------------------
type Listener = () => void;
const listeners = new Set<Listener>();
let emitTimer: ReturnType<typeof setTimeout> | null = null;
function emit(): void {
  if (emitTimer) return;
  emitTimer = setTimeout(() => {
    emitTimer = null;
    listeners.forEach(l => { try { l(); } catch (e) { /* satu listener error tidak boleh mengganggu yang lain */ } });
  }, 50);
}
export function subscribeStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// ---------------------------------------------------------------------------------------------
// Listener Firestore
// ---------------------------------------------------------------------------------------------
const EXPECTED_FIRST = COLL_KEYS.length + 2; // + dokumen pengaturan & master ruangan
const firstSnapshot = new Set<string>();
let readyResolve: (() => void) | null = null;
const readyPromise = new Promise<void>(resolve => { readyResolve = resolve; });
function markFirst(name: string): void {
  if (firstSnapshot.has(name)) return;
  firstSnapshot.add(name);
  if (firstSnapshot.size >= EXPECTED_FIRST && readyResolve) readyResolve();
}

/** Tunggu sampai data awal dari IndexedDB/server sudah dimuat (maksimal `timeoutMs`). */
export function whenReady(timeoutMs = 10000): Promise<void> {
  startStore();
  return Promise.race([readyPromise, new Promise<void>(resolve => setTimeout(resolve, timeoutMs))]);
}

const RETRY_LISTEN_MS = 60000;
let started = false;

export function startStore(): void {
  if (started) return;
  started = true;

  if (!isFirebaseClientConfigured()) {
    console.warn('[Store] Firebase belum dikonfigurasi - data hanya tersimpan di memori sesi ini.');
    if (readyResolve) readyResolve();
    return;
  }
  const db = getClientFirestore();
  if (!db) {
    if (readyResolve) readyResolve();
    return;
  }

  // Minta browser mengunci penyimpanan supaya IndexedDB tidak dihapus otomatis saat ruang
  // penyimpanan perangkat menipis.
  try {
    navigator.storage?.persist?.().then(granted => {
      console.log(`[Store] Penyimpanan permanen ${granted ? 'diizinkan' : 'belum diizinkan browser'}.`);
    }).catch(() => {});
  } catch (e) { /* abaikan */ }

  COLL_KEYS.forEach(key => listenCollection(db, key));
  listenPengaturan(db);
  listenMasterRuangs(db);
  watchPreviousSessionWrites(db);
  migrateLegacyPendingQueue(db);
  migrateLegacyAuditLogs(db);
}

function listenCollection(db: Firestore, key: CollKey): void {
  const ref = key === 'auditLogs'
    ? query(collection(db, COLLECTIONS.auditLogs), orderBy('createdAt', 'desc'), limit(AUDIT_LOG_LIMIT))
    : collection(db, COLLECTIONS[key]);

  onSnapshot(ref, { includeMetadataChanges: true }, snap => {
    const fromServer = !snap.metadata.fromCache;
    // Cache IndexedDB masih kosong (pertama kali dibuka setelah pembaruan) dan server belum
    // menjawab: pertahankan data lama dari localStorage dulu, jangan ditimpa kosong.
    if (!(snap.empty && !fromServer && legacySeeded.has(key))) {
      data[key] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    }
    markFirst(key);
    if (fromServer) { markFromServer(key); migrateLegacyCollection(db, key); }
    emit();
  }, err => {
    console.warn(`[Store] Listener ${COLLECTIONS[key]} terhenti, dicoba lagi 1 menit lagi:`, err);
    markFirst(key);
    setTimeout(() => listenCollection(db, key), RETRY_LISTEN_MS);
  });
}

function listenPengaturan(db: Firestore): void {
  onSnapshot(doc(db, 'pengaturan', 'default'), { includeMetadataChanges: true }, snap => {
    if (snap.exists()) pengaturanDoc = snap.data();
    if (!snap.metadata.fromCache) {
      pengaturanFromServer = true;
      // Pengaturan resmi sudah ada dari server - salinan lama di localStorage tidak dipakai lagi.
      if (snap.exists()) removeLegacy(LEGACY_PENGATURAN);
    }
    markFirst('pengaturan');
    emit();
  }, err => {
    console.warn('[Store] Listener pengaturan terhenti, dicoba lagi 1 menit lagi:', err);
    markFirst('pengaturan');
    setTimeout(() => listenPengaturan(db), RETRY_LISTEN_MS);
  });
}

function listenMasterRuangs(db: Firestore): void {
  onSnapshot(doc(db, 'pengaturan', 'master_ruangs'), { includeMetadataChanges: true }, snap => {
    const daftar = snap.data()?.daftar;
    if (Array.isArray(daftar) && daftar.length > 0) {
      masterRuangsDoc = daftar;
      if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
        masterRuangsFromServer = true;
        // Daftar resmi sudah ada di server - salinan lokal di localStorage tidak dibutuhkan lagi.
        removeLegacy(KEY_MASTER_RUANGS_LOCAL);
        removeLegacy(KEY_MASTER_RUANGS_SHARED);
      }
    }
    markFirst('master_ruangs');
    emit();
  }, err => {
    console.warn('[Store] Listener master ruangan terhenti, dicoba lagi 1 menit lagi:', err);
    markFirst('master_ruangs');
    setTimeout(() => listenMasterRuangs(db), RETRY_LISTEN_MS);
  });
}
export function isMasterRuangsConfirmedOnServer(): boolean { return masterRuangsFromServer; }

// Perubahan yang belum terkirim dari sesi sebelumnya (tersimpan di IndexedDB oleh SDK) ikut
// ditampilkan di indikator "menunggu sinkron" sampai terkirim.
function watchPreviousSessionWrites(db: Firestore): void {
  let done: ((ok: boolean) => void) | null = null;
  const timer = setTimeout(() => { done = trackWrite('Perubahan dari sesi sebelumnya'); }, 3000);
  waitForPendingWrites(db).then(() => {
    clearTimeout(timer);
    if (done) done(true);
  }).catch(() => {
    clearTimeout(timer);
    if (done) done(false);
  });
}

// ---------------------------------------------------------------------------------------------
// Menulis data
// ---------------------------------------------------------------------------------------------
// setDoc() langsung menyimpan perubahan ke IndexedDB perangkat dan mengantrekannya; promise-nya
// baru selesai saat server membalas. Kalau server tidak membalas dalam beberapa detik (offline /
// lambat), anggap "tersimpan di perangkat, menunggu sinkron" - SDK tetap mengirimnya nanti.
const WRITE_ACK_WAIT_MS = 4000;
const TIMEOUT = Symbol('timeout');

async function settle(p: Promise<void>, label: string, quiet = false): Promise<boolean> {
  const done = trackWrite(label);
  let waitingGaveUp = false;
  p.then(() => done(true), err => {
    done(false);
    if (quiet) {
      console.warn(`[Store] Server menolak ${label}:`, err);
    } else if (waitingGaveUp) {
      // Ditolak server setelah UI sudah bilang "tersimpan di perangkat" - beri tahu operator.
      console.error(`[Store] Server menolak ${label}:`, err);
      try {
        alert(`✗ Gagal tersimpan di server: ${label}\n${err?.message || err}\nSilakan buka dan simpan ulang data tersebut.`);
      } catch (e) { /* abaikan */ }
    }
  });

  const waitMs = typeof navigator !== 'undefined' && navigator.onLine === false ? 0 : WRITE_ACK_WAIT_MS;
  try {
    await Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(TIMEOUT), waitMs))]);
    return true;
  } catch (e) {
    if (e === TIMEOUT) {
      waitingGaveUp = true;
      return false;
    }
    console.error(`[Store] Gagal menyimpan ${label}:`, e);
    throw e;
  }
}

/** Simpan satu dokumen. true = sudah sampai server; false = tersimpan di perangkat, menunggu sinkron. */
// `quiet`: kegagalan hanya dicatat di konsol, tanpa peringatan ke operator (untuk riwayat aktivitas).
export async function writeDoc(collName: string, docId: string, payload: any, label: string, quiet = false): Promise<boolean> {
  const db = getClientFirestore();
  if (!db) return true;
  const { clean, photoWrites } = await prepareForWrite(db, collName, payload);
  const all = Promise.all([...photoWrites, setDoc(doc(db, collName, docId), clean, { merge: true })]).then(() => {});
  return settle(all, label, quiet);
}

/** Hapus satu dokumen. true = sudah sampai server; false = menunggu sinkron. */
export async function removeDoc(collName: string, docId: string, label: string): Promise<boolean> {
  const db = getClientFirestore();
  if (!db) return true;
  return settle(deleteDoc(doc(db, collName, docId)), label);
}

/** Tunggu antrean perubahan terkirim (maks. `timeoutMs`). */
export async function flushPendingSyncQueue(timeoutMs = 8000): Promise<{ succeeded: number; failed: number }> {
  const db = getClientFirestore();
  if (!db || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { succeeded: 0, failed: 0 };
  const before = getPendingSyncCount();
  await Promise.race([
    waitForPendingWrites(db).catch(() => {}),
    new Promise(resolve => setTimeout(resolve, timeoutMs))
  ]);
  const after = getPendingSyncCount();
  return { succeeded: Math.max(0, before - after), failed: after };
}

// ---------------------------------------------------------------------------------------------
// Migrasi sekali jalan dari localStorage lama
// ---------------------------------------------------------------------------------------------
// Tulis ke Firestore, lalu pastikan sudah masuk IndexedDB (getDocFromCache diproses setelah
// penulisan) sebelum salinan lama di localStorage dihapus - supaya tidak ada data yang hilang.
async function writeAndConfirmLocal(db: Firestore, collName: string, docId: string, payload: any, label: string, quiet = false): Promise<boolean> {
  const ref = doc(db, collName, docId);
  const { clean, photoWrites } = await prepareForWrite(db, collName, payload);
  const all = Promise.all([...photoWrites, setDoc(ref, clean, { merge: true })]).then(() => {});
  settle(all, label, quiet).catch(() => {});
  try {
    const snap = await getDocFromCache(ref);
    return snap.exists();
  } catch (e) {
    return false;
  }
}

let pendingQueueMigrated = false;
// Id yang ada di antrean lama sebagai "hapus" - jangan dihidupkan lagi oleh migrasi data yatim.
const legacyDeletedIds = new Set<string>();

async function migrateLegacyPendingQueue(db: Firestore): Promise<void> {
  const queue = readLegacy<any[]>(LEGACY_PENDING_QUEUE);
  if (!Array.isArray(queue) || queue.length === 0) {
    removeLegacy(LEGACY_PENDING_QUEUE);
    pendingQueueMigrated = true;
    return;
  }
  let allOk = true;
  for (const item of queue) {
    if (!item || !item.collection || !item.docId) continue;
    try {
      if (item.op === 'delete') {
        legacyDeletedIds.add(`${item.collection}/${item.docId}`);
        settle(deleteDoc(doc(db, item.collection, item.docId)), item.label || item.docId).catch(() => {});
      } else if (item.data) {
        const ok = await writeAndConfirmLocal(db, item.collection, item.docId, item.data, item.label || item.docId);
        if (!ok) allOk = false;
      }
    } catch (e) {
      allOk = false;
    }
  }
  if (allOk) removeLegacy(LEGACY_PENDING_QUEUE);
  pendingQueueMigrated = true;
  console.log(`[Store] Antrean lama (${queue.length} data) dipindahkan ke antrean Firestore.`);
}

const migratedCollections = new Set<CollKey>();
async function migrateLegacyCollection(db: Firestore, key: CollKey): Promise<void> {
  if (key === 'auditLogs' || migratedCollections.has(key)) return;
  migratedCollections.add(key);

  const legacyKey = LEGACY_KEYS[key];
  const legacy = readLegacy<any[]>(legacyKey);
  if (!Array.isArray(legacy) || legacy.length === 0) {
    removeLegacy(legacyKey);
    legacySeeded.delete(key);
    return;
  }

  // Tunggu antrean lama selesai dipindah dulu, supaya data di sana (versi terbaru) yang menang.
  while (!pendingQueueMigrated) await new Promise(r => setTimeout(r, 200));

  // Data yang ada di perangkat ini tapi TIDAK ada di server (mis. dulu gagal terkirim) - kirim.
  const collName = COLLECTIONS[key];
  const serverIds = new Set(data[key].map(x => x.id));
  const orphans = legacy.filter(x => x && x.id && !serverIds.has(x.id) && !legacyDeletedIds.has(`${collName}/${x.id}`));
  let allOk = true;
  for (const item of orphans) {
    const ok = await writeAndConfirmLocal(db, collName, item.id, item, `${collName}: ${item.nama || item.namaBarang || item.id}`);
    if (!ok) allOk = false;
  }
  if (allOk) {
    removeLegacy(legacyKey);
    legacySeeded.delete(key);
  }
  if (orphans.length > 0) console.log(`[Store] ${orphans.length} data ${collName} yang belum ada di server dikirim dari perangkat ini.`);
  if (COLL_KEYS.every(k => k === 'auditLogs' || migratedCollections.has(k))) removeLegacy(LEGACY_INITIALIZED);
}

function simpleHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
// "11/12/2026, 10.30.15" (format id-ID, WITA) -> ISO
function parseLegacyTimestamp(ts: string): string | null {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s*(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?/.exec(ts || '');
  if (!m) return null;
  const [, d, mo, y, h, mi, s] = m;
  const ms = Date.UTC(+y, +mo - 1, +d, +h - 8, +mi, +(s || 0));
  return isNaN(ms) ? null : new Date(ms).toISOString();
}

// Riwayat aktivitas dulu hanya ada di localStorage masing-masing perangkat - pindahkan ke server.
async function migrateLegacyAuditLogs(db: Firestore): Promise<void> {
  const logs = readLegacy<any[]>(LEGACY_KEYS.auditLogs);
  if (!Array.isArray(logs) || logs.length === 0) {
    removeLegacy(LEGACY_KEYS.auditLogs);
    return;
  }
  const base = Date.UTC(2000, 0, 1);
  let allOk = true;
  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];
    if (!log) continue;
    const createdAt = parseLegacyTimestamp(log.timestamp) || new Date(base + (logs.length - i) * 1000).toISOString();
    const docId = `LEGACY-${simpleHash(`${log.id}|${log.timestamp}|${log.operator}|${log.action}|${log.target}|${log.details}`)}`;
    const ok = await writeAndConfirmLocal(db, COLLECTIONS.auditLogs, docId, { ...log, id: docId, createdAt }, 'Riwayat aktivitas lama', true);
    if (!ok) allOk = false;
  }
  if (allOk) removeLegacy(LEGACY_KEYS.auditLogs);
  legacySeeded.delete('auditLogs');
  console.log(`[Store] ${logs.length} riwayat aktivitas lama dipindahkan ke server.`);
}
