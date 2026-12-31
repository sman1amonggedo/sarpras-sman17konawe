import { hargaSisa } from './utils/hargaAset';
import { Aset, Peminjaman, LogPemusnahan, LogPemeliharaan, OpnameEntry, OpnameMasterItem, PengaturanSekolah, DEFAULT_PENGATURAN, BarangHabisPakai, PengambilanBHP, PenambahanBHP, AuditLog, MasterRuang, DEFAULT_MASTER_RUANGS, KeluhanSarpras } from './types';
import {
  isFirebaseClientConfigured,
  testFirebaseClientConnection,
  saveCustomFirebaseConfig,
  clearCustomFirebaseConfig,
  getFirebaseClientConfig
} from './firebaseClient';
import * as store from './store';
import { COLLECTIONS, CollKey } from './store';

// Data utama disimpan oleh SDK Firestore di IndexedDB perangkat (lihat store.ts) - tidak lagi di
// localStorage. Fungsi-fungsi di sini menjaga bentuk API lama supaya komponen tidak perlu diubah.

// Menandai array hasil (Aset[], Peminjaman[], dst) dengan status sinkronisasi operasi TERAKHIR,
// tanpa mengubah bentuk array itu sendiri - supaya semua pemanggil lama yang cuma pakai isinya
// (mis. `setAsets(updated)`) tetap jalan seperti biasa, sementara pemanggil baru yang butuh tahu
// status bisa baca `updated.synced`.
export type SyncedArray<T> = T[] & { synced: boolean };
function withSyncFlag<T>(arr: T[], synced: boolean): SyncedArray<T> {
  return Object.assign(arr, { synced });
}

store.startStore();

/** Simpan satu item: perbarui memori, lalu kirim (tersimpan di IndexedDB & diantre bila offline). */
async function saveItem<T extends { id: string }>(key: CollKey, item: T, label: string, atFront = false): Promise<SyncedArray<T>> {
  store.upsertLocal(key, item, atFront);
  const synced = await store.writeDoc(COLLECTIONS[key], item.id, item, label);
  return withSyncFlag(store.getList<T>(key), synced);
}

async function deleteItem<T>(key: CollKey, id: string, label: string): Promise<SyncedArray<T>> {
  store.removeLocal(key, id);
  const synced = await store.removeDoc(COLLECTIONS[key], id, label);
  return withSyncFlag(store.getList<T>(key), synced);
}

/** Simpan banyak item sekaligus (dikirim paralel, jadi tidak menunggu satu per satu). */
async function saveMany<T extends { id: string }>(key: CollKey, items: T[], labelFn: (item: T) => string): Promise<boolean> {
  items.forEach(item => { if (item && item.id) store.upsertLocal(key, item); });
  const results = await Promise.all(
    items.filter(item => item && item.id).map(item => store.writeDoc(COLLECTIONS[key], item.id, item, labelFn(item)))
  );
  return results.every(Boolean);
}

const asetLabel = (a: Aset) => `Aset: ${a.nama || a.id}`;
const bhpLabel = (b: BarangHabisPakai) => `BHP: ${b.nama || b.id}`;

function readLegacyPengaturan(): Partial<PengaturanSekolah> {
  try {
    const raw = localStorage.getItem('esarpras_pengaturan');
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

function buildPengaturan(): PengaturanSekolah {
  const serverDoc = store.getPengaturanDoc();
  // Selama pengaturan dari server belum pernah diterima, pakai salinan lama di perangkat ini.
  const merged: PengaturanSekolah = serverDoc && Object.keys(serverDoc).length > 0
    ? { ...DEFAULT_PENGATURAN, ...serverDoc }
    : { ...DEFAULT_PENGATURAN, ...readLegacyPengaturan() };

  // Bersihkan sisa konfigurasi Google Sheets/Apps Script lama (fitur ini sudah dihapus,
  // Firebase Firestore adalah satu-satunya backend cloud) agar tidak salah terbaca di tempat lain
  merged.googleAppsScriptUrl = '';
  merged.googleSpreadsheetUrl = '';
  merged.googleDriveFolderId = '';

  // Pastikan nama sekolah resmi terformat SMA Negeri 17 Konawe jika ada nama lama atau typo
  // (mencakup varian lama "SMAN 1 Amonggedo" dalam berbagai huruf besar/kecil)
  if (!merged.namaSekolah || /amonggedo/i.test(merged.namaSekolah) || merged.namaSekolah === 'SMAN 17 Konawe') {
    merged.namaSekolah = 'SMA Negeri 17 Konawe';
  }
  return merged;
}

function readLocalMasterRuangs(): MasterRuang[] | null {
  try {
    const raw = localStorage.getItem(store.KEY_MASTER_RUANGS_LOCAL);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) { /* abaikan */ }
  return null;
}

// Daftar ruangan: daftar resmi di server (kalau sudah ada). Sebelum ada, pakai daftar lokal
// perangkat ini (disimpan kecil di localStorage) supaya daftar yang benar tidak hilang sebelum
// admin sempat mengirimnya dari menu Master Ruangan.
async function persistMasterRuangs(list: MasterRuang[], publish: boolean): Promise<void> {
  if (publish || store.isMasterRuangsOnServer()) {
    store.setMasterRuangsLocal(list);
    await store.writeDoc('pengaturan', 'master_ruangs', { daftar: list, updatedAt: new Date().toISOString() }, 'Master Ruangan');
  } else {
    try { localStorage.setItem(store.KEY_MASTER_RUANGS_LOCAL, JSON.stringify(list)); } catch (e) { /* abaikan */ }
  }
}

export interface AllData {
  asets: Aset[];
  peminjamans: Peminjaman[];
  pemusnahans: LogPemusnahan[];
  pemeliharaans: LogPemeliharaan[];
  opnameEntries: OpnameEntry[];
  opnameMasterList: OpnameMasterItem[];
  pengaturan: PengaturanSekolah;
  bhp: BarangHabisPakai[];
  pengambilanBhp: PengambilanBHP[];
  penambahanBhp: PenambahanBHP[];
  keluhan: KeluhanSarpras[];
}

// Dynamic API client that handles syncs
export const api = {
  /** Data saat ini di memori (langsung, tanpa menunggu). */
  getSnapshot(): AllData {
    return {
      asets: store.getList<Aset>('asets'),
      peminjamans: store.getList<Peminjaman>('peminjamans'),
      pemusnahans: store.getList<LogPemusnahan>('pemusnahans'),
      pemeliharaans: store.getList<LogPemeliharaan>('pemeliharaans'),
      opnameEntries: store.getList<OpnameEntry>('opnameEntries'),
      opnameMasterList: store.getList<OpnameMasterItem>('opnameMasterList'),
      pengaturan: buildPengaturan(),
      bhp: store.getList<BarangHabisPakai>('bhp'),
      pengambilanBhp: store.getList<PengambilanBHP>('pengambilanBhp'),
      penambahanBhp: store.getList<PenambahanBHP>('penambahanBhp'),
      keluhan: store.getList<KeluhanSarpras>('keluhan')
    };
  },

  // Get all data (menunggu data awal dari IndexedDB/server selesai dimuat)
  async getAll(): Promise<AllData> {
    await store.whenReady();
    return this.getSnapshot();
  },

  // Save/Update Aset
  async saveAset(aset: Aset): Promise<SyncedArray<Aset>> {
    return saveItem('asets', aset, asetLabel(aset));
  },

  // Save multiple asets at once (Bulk import massal)
  async saveMultipleAsets(newAsets: Aset[]): Promise<SyncedArray<Aset>> {
    if (!newAsets || newAsets.length === 0) {
      return withSyncFlag(store.getList<Aset>('asets'), true);
    }
    const synced = await saveMany('asets', newAsets, asetLabel);
    return withSyncFlag(store.getList<Aset>('asets'), synced);
  },

  // Delete Aset
  async deleteAset(id: string): Promise<SyncedArray<Aset>> {
    return deleteItem<Aset>('asets', id, `Hapus Aset: ${id}`);
  },

  // Ganti kode (ID) sebuah aset saat diedit: simpan dengan ID baru, hapus dokumen ID lama, dan
  // pindahkan riwayat peminjaman / pemeliharaan / pemusnahan ke ID baru. BUKAN menambah aset baru.
  async renameAset(oldId: string, aset: Aset): Promise<SyncedArray<Aset>> {
    const writes: Promise<boolean>[] = [];
    for (const key of ['peminjamans', 'pemeliharaans', 'pemusnahans'] as const) {
      for (const r of store.getList<any>(key).filter((x: any) => x.asetId === oldId)) {
        const moved = { ...r, asetId: aset.id, updatedAt: new Date().toISOString() };
        store.upsertLocal(key, moved);
        writes.push(store.writeDoc(COLLECTIONS[key], moved.id, moved, `Pindah riwayat ke ${aset.id}`));
      }
    }
    store.upsertLocal('asets', aset);
    store.removeLocal('asets', oldId);
    const [saved, deleted, ...rest] = await Promise.all([
      store.writeDoc(COLLECTIONS.asets, aset.id, aset, asetLabel(aset)),
      store.removeDoc(COLLECTIONS.asets, oldId, `Ganti kode aset: ${oldId} -> ${aset.id}`),
      ...writes
    ]);
    return withSyncFlag(store.getList<Aset>('asets'), saved && deleted && rest.every(Boolean));
  },

  // Split single bulk aset into individual 1-unit asets atomically
  async splitAset(oldId: string, newAsets: Aset[]): Promise<SyncedArray<Aset>> {
    store.removeLocal('asets', oldId);
    const [deleted, added] = await Promise.all([
      store.removeDoc(COLLECTIONS.asets, oldId, `Hapus Aset (split): ${oldId}`),
      saveMany('asets', newAsets, asetLabel)
    ]);
    return withSyncFlag(store.getList<Aset>('asets'), deleted && added);
  },

  // Save/Update Peminjaman
  async savePeminjaman(pinjam: Peminjaman): Promise<SyncedArray<Peminjaman>> {
    return saveItem('peminjamans', pinjam, `Peminjaman: ${pinjam.namaAset || pinjam.id} oleh ${pinjam.namaPeminjam || '-'}`);
  },

  // Save Log Pemusnahan (Penghapusan Aset)
  async savePemusnahan(log: LogPemusnahan): Promise<SyncedArray<LogPemusnahan>> {
    // Update target asset quantity or mark as 'Dihapuskan'
    const target = store.getList<Aset>('asets').find(x => x.id === log.asetId);
    let asetWrite: Promise<boolean> = Promise.resolve(true);
    if (target) {
      const currentAset = { ...target };
      const kuantitasDihapus = typeof log.jumlah === 'number' && log.jumlah > 0 ? log.jumlah : 1;
      const sisaKuantitas = Math.max(0, (currentAset.jumlah || 1) - kuantitasDihapus);

      if (sisaKuantitas === 0) {
        currentAset.kondisi = 'Dihapuskan';
        currentAset.jumlah = 0;
      } else {
        // Pemusnahan sebagian (parsial): kurangi stok aset tanpa menghapus seluruh unit yang masih aktif
        currentAset.hargaPerolehan = hargaSisa(currentAset, sisaKuantitas);
        currentAset.jumlah = sisaKuantitas;
      }
      currentAset.updatedAt = new Date().toISOString();
      store.upsertLocal('asets', currentAset);
      asetWrite = store.writeDoc(COLLECTIONS.asets, currentAset.id, currentAset, asetLabel(currentAset));
    }

    const [, result] = await Promise.all([
      asetWrite,
      saveItem('pemusnahans', log, `Pemusnahan: ${log.namaAset || log.id}`)
    ]);
    return result;
  },

  // Save/Update Pemeliharaan (Perawatan/Perbaikan Aset)
  async savePemeliharaan(log: LogPemeliharaan): Promise<SyncedArray<LogPemeliharaan>> {
    // Jika kondisi aset berubah setelah perawatan, perbarui juga data aset terkait
    let asetWrite: Promise<boolean> = Promise.resolve(true);
    if (log.kondisiSesudah) {
      const target = store.getList<Aset>('asets').find(x => x.id === log.asetId);
      if (target && target.kondisi !== log.kondisiSesudah) {
        const updatedAset = { ...target, kondisi: log.kondisiSesudah, updatedAt: new Date().toISOString() };
        store.upsertLocal('asets', updatedAset);
        asetWrite = store.writeDoc(COLLECTIONS.asets, updatedAset.id, updatedAset, asetLabel(updatedAset));
      }
    }

    const [, result] = await Promise.all([
      asetWrite,
      saveItem('pemeliharaans', log, `Pemeliharaan: ${log.namaAset || log.id}`)
    ]);
    return result;
  },

  // Delete Pemeliharaan
  async deletePemeliharaan(id: string): Promise<SyncedArray<LogPemeliharaan>> {
    return deleteItem<LogPemeliharaan>('pemeliharaans', id, `Hapus Pemeliharaan: ${id}`);
  },

  // Save/Update Opname 2026 (Sensus Fisik BMD)
  async saveOpnameEntry(entry: OpnameEntry): Promise<SyncedArray<OpnameEntry>> {
    return saveItem('opnameEntries', entry, `Opname: ${entry.namaBarang || entry.id}`);
  },

  // Delete Opname Entry
  async deleteOpnameEntry(id: string): Promise<SyncedArray<OpnameEntry>> {
    return deleteItem<OpnameEntry>('opnameEntries', id, `Hapus Opname: ${id}`);
  },

  // Save/Update Pengaturan
  async savePengaturan(cfg: PengaturanSekolah): Promise<PengaturanSekolah> {
    store.setPengaturanLocal(cfg);
    await store.writeDoc('pengaturan', 'default', cfg, 'Pengaturan Sekolah');
    return cfg;
  },

  // Foto disimpan sebagai base64 langsung (Firebase Firestore), tidak lagi via Google Drive
  async uploadPhotoToDrive(base64Data: string, _filename: string): Promise<string> {
    return base64Data;
  },

  // Save/Update Barang Habis Pakai (BHP)
  async saveBHP(item: BarangHabisPakai): Promise<SyncedArray<BarangHabisPakai>> {
    return saveItem('bhp', item, bhpLabel(item));
  },

  // Delete Barang Habis Pakai (BHP)
  async deleteBHP(id: string): Promise<SyncedArray<BarangHabisPakai>> {
    return deleteItem<BarangHabisPakai>('bhp', id, `Hapus BHP: ${id}`);
  },

  // Save/Update Pengambilan BHP (Issuance / Disbursement)
  async savePengambilanBHP(pengambilan: PengambilanBHP): Promise<SyncedArray<PengambilanBHP>> {
    const old = store.getList<PengambilanBHP>('pengambilanBhp').find(x => x.id === pengambilan.id);
    // Pengambilan baru: kurangi stok sejumlah yang diambil. Edit: sesuaikan selisihnya saja.
    const diff = old ? pengambilan.jumlahDiambil - old.jumlahDiambil : pengambilan.jumlahDiambil;

    let bhpWrite: Promise<boolean> = Promise.resolve(true);
    if (diff !== 0) {
      const target = store.getList<BarangHabisPakai>('bhp').find(x => x.id === pengambilan.bhpId);
      if (target) {
        const updatedBhp = { ...target, stokSekarang: Math.max(0, target.stokSekarang - diff) };
        store.upsertLocal('bhp', updatedBhp);
        bhpWrite = store.writeDoc(COLLECTIONS.bhp, updatedBhp.id, updatedBhp, bhpLabel(updatedBhp));
      }
    }

    const [, result] = await Promise.all([
      bhpWrite,
      saveItem('pengambilanBhp', pengambilan, `Pengambilan BHP: ${pengambilan.namaBhp || pengambilan.id} oleh ${pengambilan.namaPenerima || '-'}`)
    ]);
    return result;
  },

  // Tambah stok (pembelian ulang) BHP: stok bertambah sejumlah yang dibeli. Edit: sesuaikan selisihnya.
  async savePenambahanBHP(penambahan: PenambahanBHP): Promise<SyncedArray<PenambahanBHP>> {
    const old = store.getList<PenambahanBHP>('penambahanBhp').find(x => x.id === penambahan.id);
    const diff = old ? penambahan.jumlah - old.jumlah : penambahan.jumlah;
    let bhpWrite: Promise<boolean> = Promise.resolve(true);
    if (diff !== 0) {
      const target = store.getList<BarangHabisPakai>('bhp').find(x => x.id === penambahan.bhpId);
      if (target) {
        // Barang lama (batas minimum 0) yang dibeli lagi kembali memakai peringatan stok.
        const updatedBhp = {
          ...target,
          stokSekarang: Math.max(0, target.stokSekarang + diff),
          stokMinimum: target.stokMinimum === 0 ? 1 : target.stokMinimum,
          updatedAt: new Date().toISOString()
        };
        store.upsertLocal('bhp', updatedBhp);
        bhpWrite = store.writeDoc(COLLECTIONS.bhp, updatedBhp.id, updatedBhp, bhpLabel(updatedBhp));
      }
    }
    const [, result] = await Promise.all([
      bhpWrite,
      saveItem('penambahanBhp', penambahan, `Tambah stok BHP: ${penambahan.namaBhp || penambahan.bhpId} (+${penambahan.jumlah} ${penambahan.satuan || ''})`)
    ]);
    return result;
  },

  // Hapus catatan tambah stok: stok barang dikurangi kembali sejumlah catatan itu.
  async deletePenambahanBHP(id: string): Promise<SyncedArray<PenambahanBHP>> {
    const old = store.getList<PenambahanBHP>('penambahanBhp').find(x => x.id === id);
    let bhpWrite: Promise<boolean> = Promise.resolve(true);
    if (old) {
      const target = store.getList<BarangHabisPakai>('bhp').find(x => x.id === old.bhpId);
      if (target) {
        const updatedBhp = { ...target, stokSekarang: Math.max(0, target.stokSekarang - old.jumlah), updatedAt: new Date().toISOString() };
        store.upsertLocal('bhp', updatedBhp);
        bhpWrite = store.writeDoc(COLLECTIONS.bhp, updatedBhp.id, updatedBhp, bhpLabel(updatedBhp));
      }
    }
    const [, result] = await Promise.all([bhpWrite, deleteItem<PenambahanBHP>('penambahanBhp', id, `Hapus tambah stok BHP: ${id}`)]);
    return result;
  },

  getMasterRuangs(): MasterRuang[] {
    const fromServer = store.getMasterRuangsDoc();
    if (fromServer && fromServer.length > 0) return [...fromServer];
    return readLocalMasterRuangs() || [...DEFAULT_MASTER_RUANGS];
  },

  // `publish` hanya true dari menu Master Ruangan (admin), supaya perangkat yang daftarnya masih
  // bawaan tidak menimpa daftar asli di server lewat tambah-cepat ruangan.
  async saveMasterRuang(ruang: MasterRuang, operator?: string, publish = true): Promise<MasterRuang[]> {
    const list = this.getMasterRuangs();
    const index = list.findIndex(r => r.id === ruang.id || (r.nama || '').toLowerCase().trim() === (ruang.nama || '').toLowerCase().trim());
    let updated: MasterRuang[];
    if (index >= 0) {
      updated = [...list];
      updated[index] = { ...updated[index], ...ruang };
    } else {
      updated = [...list, ruang];
    }
    await persistMasterRuangs(updated, publish);

    // Record audit log
    await this.recordAuditLog(
      operator || 'Admin Sarpras',
      'KELOLA_RUANG',
      ruang.nama,
      `Menyimpan data master ruangan (${ruang.kategori})`
    );

    return updated;
  },

  // Tetapkan ruangan-ruangan yang berada di dalam sebuah gedung (KIB C) sekaligus, langsung dari
  // form gedung - ruangan lain yang sebelumnya tercatat di gedung ini dilepas.
  async setRuangGedung(gedungId: string, gedungNama: string, ruangIds: string[], operator?: string): Promise<MasterRuang[]> {
    const pilih = new Set(ruangIds);
    let berubah = false;
    const updated = this.getMasterRuangs().map(r => {
      if (pilih.has(r.id)) {
        if (r.idGedungKibC === gedungId && r.namaGedungKibC === gedungNama) return r;
        berubah = true;
        return { ...r, idGedungKibC: gedungId, namaGedungKibC: gedungNama };
      }
      if (r.idGedungKibC === gedungId) {
        berubah = true;
        const { idGedungKibC, namaGedungKibC, ...rest } = r;
        return rest as MasterRuang;
      }
      return r;
    });
    if (!berubah) return updated;
    await persistMasterRuangs(updated, true);
    await this.recordAuditLog(operator || 'Admin Sarpras', 'KELOLA_RUANG', gedungNama, `Menetapkan ${ruangIds.length} ruangan di gedung ${gedungId}`);
    return updated;
  },

  async deleteMasterRuang(id: string, operator?: string): Promise<MasterRuang[]> {
    const list = this.getMasterRuangs();
    const target = list.find(r => r.id === id);
    const updated = list.filter(r => r.id !== id);
    await persistMasterRuangs(updated, true);

    if (target) {
      await this.recordAuditLog(
        operator || 'Admin Sarpras',
        'KELOLA_RUANG',
        target.nama,
        `Menghapus ruangan ${target.nama} dari master data`
      );
    }

    return updated;
  },

  getAuditLogs(): AuditLog[] {
    return store.getList<AuditLog>('auditLogs');
  },

  // Riwayat aktivitas sekarang disimpan di server (koleksi audit_logs), jadi sama di semua perangkat.
  // Tidak ditunggu sampai terkirim supaya tidak memperlambat tombol Simpan.
  async recordAuditLog(
    operator: string,
    action: AuditLog['action'],
    target: string,
    details: string
  ): Promise<AuditLog[]> {
    const now = new Date();
    const id = `LOG-${now.getTime()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const newLog = {
      id,
      timestamp: now.toLocaleString('id-ID', { timeZone: 'Asia/Makassar' }),
      operator: operator || 'Nursamsi Muslim Widuri, S.Pd.',
      action,
      target,
      details,
      createdAt: now.toISOString()
    };
    store.upsertLocal('auditLogs', newLog, true);
    store.writeDoc(COLLECTIONS.auditLogs, id, newLog, 'Riwayat aktivitas', true).catch(err => {
      console.warn('[API] Gagal mencatat riwayat aktivitas:', err);
    });
    return this.getAuditLogs();
  },

  // Kirim ulang seluruh data di perangkat ini ke server (tanpa efek samping ke stok/jumlah).
  async syncAllLocalToCloud(
    onProgress?: (done: number, total: number, label: string) => void
  ): Promise<{ success: boolean; message: string; syncedCount: number }> {
    const groups: CollKey[] = ['asets', 'peminjamans', 'pemusnahans', 'pemeliharaans', 'bhp', 'pengambilanBhp', 'penambahanBhp', 'keluhan'];
    const jobs: { coll: string; id: string; data: any; label: string }[] = [];
    for (const key of groups) {
      for (const item of store.getList<any>(key)) {
        if (item && item.id) jobs.push({ coll: COLLECTIONS[key], id: item.id, data: item, label: `${COLLECTIONS[key]}: ${item.nama || item.namaAset || item.id}` });
      }
    }
    jobs.push({ coll: 'pengaturan', id: 'default', data: buildPengaturan(), label: 'Pengaturan Sekolah' });
    if (store.isMasterRuangsOnServer()) {
      jobs.push({ coll: 'pengaturan', id: 'master_ruangs', data: { daftar: this.getMasterRuangs(), updatedAt: new Date().toISOString() }, label: 'Master Ruangan' });
    }

    let done = 0;
    let syncedCount = 0;
    const errors: string[] = [];
    await Promise.all(jobs.map(job =>
      store.writeDoc(job.coll, job.id, job.data, job.label)
        .then(() => { syncedCount++; })
        .catch((e: any) => { errors.push(`${job.label}: ${e?.message}`); })
        .finally(() => { done++; onProgress?.(done, jobs.length, job.label); })
    ));

    if (errors.length > 0 && syncedCount === 0) {
      return {
        success: false,
        message: `Gagal menyinkronkan data: ${errors.slice(0, 2).join(', ')}`,
        syncedCount
      };
    }

    return {
      success: true,
      message: `Berhasil menyinkronkan ${syncedCount} data inventaris sarpras ke Cloud!`,
      syncedCount
    };
  },

  // Export full JSON backup
  exportBackupData(): string {
    const snapshot = this.getSnapshot();
    const backup = {
      version: '2.0',
      timestamp: new Date().toISOString(),
      schoolName: 'SMA Negeri 17 Konawe',
      asets: snapshot.asets,
      peminjamans: snapshot.peminjamans,
      pemusnahans: snapshot.pemusnahans,
      pemeliharaans: snapshot.pemeliharaans,
      opnameEntries: snapshot.opnameEntries,
      bhp: snapshot.bhp,
      pengambilanBhp: snapshot.pengambilanBhp,
      penambahanBhp: snapshot.penambahanBhp,
      keluhan: snapshot.keluhan,
      pengaturan: snapshot.pengaturan,
      masterRuangs: this.getMasterRuangs(),
      auditLogs: this.getAuditLogs()
    };
    return JSON.stringify(backup, null, 2);
  },

  // Import JSON backup: tulis ke penyimpanan perangkat & kirim ke server
  async importBackupData(jsonString: string): Promise<{ success: boolean; message: string; count: number }> {
    try {
      const data = JSON.parse(jsonString);
      if (!data || typeof data !== 'object') {
        throw new Error('Format file cadangan tidak valid (bukan JSON).');
      }

      const pairs: [CollKey, any][] = [
        ['asets', data.asets],
        ['peminjamans', data.peminjamans],
        ['pemusnahans', data.pemusnahans],
        ['pemeliharaans', data.pemeliharaans],
        ['opnameEntries', data.opnameEntries],
        ['bhp', data.bhp],
        ['pengambilanBhp', data.pengambilanBhp],
        ['penambahanBhp', data.penambahanBhp],
        ['keluhan', data.keluhan],
        ['auditLogs', data.auditLogs]
      ];
      const writes: Promise<boolean>[] = [];
      for (const [key, list] of pairs) {
        if (Array.isArray(list)) {
          writes.push(saveMany(key, list.filter((x: any) => x && x.id), (x: any) => `${COLLECTIONS[key]}: ${x.nama || x.id}`));
        }
      }
      if (Array.isArray(data.masterRuangs) && data.masterRuangs.length > 0) {
        writes.push(persistMasterRuangs(data.masterRuangs, true).then(() => true));
      }
      if (data.pengaturan && typeof data.pengaturan === 'object') {
        writes.push(this.savePengaturan({ ...DEFAULT_PENGATURAN, ...data.pengaturan }).then(() => true));
      }

      const totalAsets = Array.isArray(data.asets) ? data.asets.length : 0;

      // Pengiriman ke server berjalan di latar belakang (tersimpan aman di perangkat lebih dulu)
      Promise.all(writes).catch(err => console.warn('[Backup] Background sync error:', err));

      return {
        success: true,
        message: `Cadangan data berhasil dipulihkan (${totalAsets} aset sarpras dimuat).`,
        count: totalAsets
      };
    } catch (e: any) {
      return {
        success: false,
        message: `Gagal memulihkan cadangan: ${e.message}`,
        count: 0
      };
    }
  },

  getFirebaseConfig() {
    return getFirebaseClientConfig();
  },

  isFirebaseConfigured() {
    return isFirebaseClientConfigured();
  },

  saveFirebaseConfig(config: string | object) {
    return saveCustomFirebaseConfig(config);
  },

  clearFirebaseConfig() {
    clearCustomFirebaseConfig();
  },

  testFirebaseConnection() {
    return testFirebaseClientConnection();
  },

  getKeluhan(): KeluhanSarpras[] {
    return store.getList<KeluhanSarpras>('keluhan');
  },

  async saveKeluhan(item: KeluhanSarpras): Promise<SyncedArray<KeluhanSarpras>> {
    return saveItem('keluhan', item, `Keluhan: ${item.namaBarangFasilitas || item.id}`, true);
  },

  async deleteKeluhan(id: string): Promise<SyncedArray<KeluhanSarpras>> {
    return deleteItem<KeluhanSarpras>('keluhan', id, `Hapus Keluhan: ${id}`);
  }
};
