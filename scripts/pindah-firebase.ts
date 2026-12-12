// Pindahkan seluruh data dari project Firebase lama ke project Firebase baru, sambil memisahkan
// foto ke koleksi `fotos` (lihat src/fotoRefs.ts).
//
// Konfigurasi:
//   - project LAMA dibaca dari .env.local        (VITE_FIREBASE_API_KEY, VITE_FIREBASE_PROJECT_ID, ...)
//   - project BARU dibaca dari .env.baru.local   (nama variabel sama)
//
// Pemakaian (dari folder e-sarpras):
//   npx tsx scripts/pindah-firebase.ts          -> salin semua data lama ke project baru
//   npx tsx scripts/pindah-firebase.ts --hitung -> hanya hitung dokumen di kedua project
//   npx tsx scripts/pindah-firebase.ts --hanya=opname_2026 --tanpa-timpa
//       -> hanya koleksi tertentu, dan lewati dokumen yang sudah ada di project baru
//          (supaya data yang sudah diisi di project baru tidak tertimpa versi lama)
//
// Aman dijalankan ulang: dokumen ditulis dengan id yang sama (menimpa isi yang sama).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import {
  getFirestore, collection, getDocsFromServer, doc, writeBatch, getCountFromServer, Firestore, terminate,
  query, orderBy, limit, startAfter, documentId, QueryDocumentSnapshot, DocumentData
} from 'firebase/firestore';
import { PHOTO_COLLECTION, externalizePhotos } from '../src/fotoRefs';

const PAGE = 25;

const COLLECTIONS = [
  'pengaturan', 'asets', 'peminjamans', 'pemusnahans', 'pemeliharaans', 'opname_2026',
  'opname_master_2026', 'bhp', 'pengambilan_bhp', 'keluhan', 'audit_logs'
];
const PHOTO_COLLS = new Set(['asets', 'peminjamans', 'pemusnahans', 'pemeliharaans', 'opname_2026', 'bhp', 'pengambilan_bhp', 'keluhan']);

function readEnv(file: string) {
  const env: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  const cfg = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID
  };
  if (!cfg.apiKey || !cfg.projectId) throw new Error(`Konfigurasi Firebase di ${file} tidak lengkap.`);
  return cfg;
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

async function countAll(db: Firestore, extra: string[] = []): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const name of [...COLLECTIONS, ...extra]) {
    out[name] = (await getCountFromServer(collection(db, name))).data().count;
  }
  return out;
}

// Batch Firestore dibatasi 500 operasi dan ±10 MB per permintaan - kirim per ±8 MB.
class BatchWriter {
  private batch: ReturnType<typeof writeBatch>;
  private ops = 0;
  private bytes = 0;
  written = 0;
  constructor(private db: Firestore) { this.batch = writeBatch(db); }
  async set(path: [string, string], data: any) {
    const size = JSON.stringify(data).length;
    if (this.ops >= 400 || this.bytes + size > 8_000_000) await this.flush();
    this.batch.set(doc(this.db, path[0], path[1]), data);
    this.ops++;
    this.bytes += size;
  }
  async flush() {
    if (this.ops === 0) return;
    await this.batch.commit();
    this.written += this.ops;
    this.batch = writeBatch(this.db);
    this.ops = 0;
    this.bytes = 0;
  }
}

async function main() {
  const oldCfg = readEnv('.env.local');
  const newCfg = readEnv('.env.baru.local');
  if (oldCfg.projectId === newCfg.projectId) throw new Error('Project lama dan baru sama - periksa .env.baru.local');

  const oldDb = getFirestore(initializeApp(oldCfg, 'lama'));
  const newDb = getFirestore(initializeApp(newCfg, 'baru'));
  console.log(`Project lama: ${oldCfg.projectId}\nProject baru: ${newCfg.projectId}\n`);

  if (process.argv.includes('--hitung')) {
    const [a, b] = [await countAll(oldDb), await countAll(newDb, [PHOTO_COLLECTION])];
    console.table(Object.keys(b).map(k => ({ koleksi: k, lama: a[k] ?? '-', baru: b[k] })));
    await Promise.all([terminate(oldDb), terminate(newDb)]);
    return;
  }

  const onlyArg = process.argv.find(a => a.startsWith('--hanya='));
  const selected = onlyArg ? onlyArg.slice('--hanya='.length).split(',').filter(Boolean) : COLLECTIONS;
  const unknown = selected.filter(n => !COLLECTIONS.includes(n));
  if (unknown.length) throw new Error(`Koleksi tidak dikenal: ${unknown.join(', ')}`);
  const noOverwrite = process.argv.includes('--tanpa-timpa');
  if (onlyArg || noOverwrite) console.log(`Koleksi: ${selected.join(', ')}${noOverwrite ? ' (tanpa menimpa data yang sudah ada)' : ''}\n`);

  const writer = new BatchWriter(newDb);
  const photosWritten = new Set<string>();
  const expected: Record<string, number> = {};
  let bytesBefore = 0;
  let bytesAfter = 0;
  let photoBytes = 0;

  let skipped = 0;
  for (const name of selected) {
    // Baca langsung dari server: getDocs() biasa diam-diam mengembalikan hasil kosong dari cache
    // saat server menolak (mis. kuota habis) - itu yang membuat data opname tidak ikut tersalin.
    const serverCount = (await getCountFromServer(collection(oldDb, name))).data().count;
    expected[name] = serverCount;
    // Mode tanpa-timpa: dokumen di project baru dipertahankan HANYA kalau lebih baru (updatedAt)
    // daripada versi di project lama. Salinan lama dari localStorage perangkat (kadang fotonya
    // sudah "disederhanakan") tetap ditimpa dengan versi lengkap dari server lama.
    const existing = new Map<string, string>();
    if (noOverwrite) (await getDocsFromServer(collection(newDb, name))).forEach(d => existing.set(d.id, String(d.data().updatedAt || '')));
    // Kemajuan disimpan di file, supaya kalau komputer mati/terputus, menjalankan ulang
    // melanjutkan dari dokumen terakhir yang sudah tersimpan (tidak mengulang dari awal).
    const progressFile = `.salin-${name}.progress.json`;
    const done = new Set<string>(existsSync(progressFile) ? JSON.parse(readFileSync(progressFile, 'utf8')) : []);
    if (done.size) console.log(`  melanjutkan: ${done.size} dokumen sudah tersalin sebelumnya`);
    // Dibaca per halaman kecil dan langsung ditulis: koleksi besar (opname, ratusan MB foto)
    // ditolak server ("RESOURCE_EXHAUSTED") bila diambil sekaligus.
    let read = 0;
    let last: QueryDocumentSnapshot<DocumentData> | null = null;
    for (;;) {
      const q = last
        ? query(collection(oldDb, name), orderBy(documentId()), startAfter(last), limit(PAGE))
        : query(collection(oldDb, name), orderBy(documentId()), limit(PAGE));
      let page;
      for (let attempt = 1; ; attempt++) {
        try { page = await getDocsFromServer(q); break; }
        catch (e) { if (attempt >= 5) throw e; await new Promise(r => setTimeout(r, 5000 * attempt)); }
      }
      read += page.size;
      for (const d of page.docs) {
        if (done.has(d.id)) continue;
        if (existing.has(d.id)) {
          const newer = existing.get(d.id)!;
          const older = String(d.data().updatedAt || '');
          if (newer && newer > older) { skipped++; done.add(d.id); continue; }
        }
        let data = d.data();
        bytesBefore += JSON.stringify(data).length;
        if (PHOTO_COLLS.has(name)) {
          const photos: [string, string][] = [];
          data = externalizePhotos(data, (id, photo) => {
            if (photosWritten.has(id)) return;
            photosWritten.add(id);
            photoBytes += photo.length;
            photos.push([id, photo]);
          });
          // foto ditulis lebih dulu daripada dokumen utamanya
          for (const [id, photo] of photos) {
            await writer.set([PHOTO_COLLECTION, id], { data: photo, createdAt: new Date().toISOString() });
          }
        }
        bytesAfter += JSON.stringify(data).length;
        await writer.set([name, d.id], data);
        done.add(d.id);
      }
      await writer.flush();
      writeFileSync(progressFile, JSON.stringify([...done]));
      console.log(`  ${name}: ${read}/${serverCount} diproses`);
      if (page.size < PAGE) break;
      last = page.docs[page.docs.length - 1];
    }
    const snap = { size: read };
    if (snap.size !== serverCount) {
      throw new Error(`${name}: terbaca ${snap.size} dari ${serverCount} dokumen di server lama - dihentikan.`);
    }
    await writer.flush();
    console.log(`✓ ${name}: ${snap.size} dokumen${existing.size ? ` (${existing.size} sudah ada di project baru)` : ''}`);
  }
  await writer.flush();

  console.log(`\nFoto dipisah: ${photosWritten.size} foto (${mb(photoBytes)})`);
  console.log(`Ukuran data utama: ${mb(bytesBefore)} -> ${mb(bytesAfter)}`);
  console.log(`Total ditulis ke project baru: ${writer.written} dokumen${skipped ? `, ${skipped} dilewati karena versi di project baru lebih baru` : ''}\n`);

  console.log('Mencocokkan jumlah dokumen...');
  const counted: Record<string, number> = {};
  for (const name of [...selected, PHOTO_COLLECTION]) {
    counted[name] = (await getCountFromServer(collection(newDb, name))).data().count;
  }
  let ok = true;
  const rows = Object.keys(counted).map(k => {
    const want = k === PHOTO_COLLECTION ? photosWritten.size : expected[k];
    // Foto & mode tanpa-timpa: project baru boleh berisi lebih banyak (data dari run sebelumnya
    // atau yang diisi langsung di project baru), asal tidak kurang.
    const same = k === PHOTO_COLLECTION || noOverwrite ? counted[k] >= want : counted[k] === want;
    if (!same) ok = false;
    return { koleksi: k, lama: want, baru: counted[k], cocok: same ? 'ya' : 'TIDAK' };
  });
  console.table(rows);
  console.log(ok ? '\n✓ SEMUA COCOK' : '\n✗ ADA YANG TIDAK COCOK - jangan ganti konfigurasi dulu');
  await Promise.all([terminate(oldDb), terminate(newDb)]);
  process.exit(ok ? 0 : 1);
}

main().catch(err => {
  console.error('\n✗ GAGAL:', err?.message || err);
  process.exit(1);
});
