// Pemisahan foto dari data utama.
//
// Foto (string base64 "data:...") tidak lagi disimpan di dalam dokumen aset/opname/dst. Setiap
// foto disimpan sebagai satu dokumen di koleksi `fotos`, dan di data utama diganti penanda
// "fotoref:<id>". Akibatnya data utama jadi kecil (cepat dimuat & disinkron), dan foto hanya
// diunduh sekali per perangkat (dokumen foto tidak pernah berubah, jadi cukup dari cache).
//
// Id foto dihitung dari isinya, jadi foto yang sama selalu punya id yang sama (tidak dobel).
// Modul ini murni (tanpa browser/Firestore) supaya bisa dipakai juga oleh skrip pindah data.

export const PHOTO_COLLECTION = 'fotos';
export const REF_PREFIX = 'fotoref:';

// Hanya string data: yang cukup besar dianggap foto/berkas (logo kecil, ikon, dll dibiarkan).
const MIN_PHOTO_LENGTH = 1000;

export function isPhotoData(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('data:') && value.length >= MIN_PHOTO_LENGTH;
}

export function isPhotoRef(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(REF_PREFIX);
}

// cyrb53 - hash 53-bit sederhana dan cepat
function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function photoIdFor(data: string): string {
  return `F${cyrb53(data).toString(36)}${data.length.toString(36)}`;
}

/** Ubah setiap string di dalam `value` (rekursif, termasuk string JSON array lama). */
function mapStrings(value: any, fn: (s: string) => string, needle: string): any {
  if (typeof value === 'string') {
    // fotoUrl lama bisa berupa string JSON array: '["data:...","data:..."]'
    if (value.startsWith('[') && value.includes(needle)) {
      try {
        const arr = JSON.parse(value);
        if (Array.isArray(arr)) {
          return JSON.stringify(arr.map(item => (typeof item === 'string' ? fn(item) : item)));
        }
      } catch (e) { /* bukan JSON - perlakukan sebagai string biasa */ }
    }
    return fn(value);
  }
  if (Array.isArray(value)) return value.map(v => mapStrings(v, fn, needle));
  if (value && typeof value === 'object') {
    const out: any = {};
    for (const k of Object.keys(value)) out[k] = mapStrings(value[k], fn, needle);
    return out;
  }
  return value;
}

/** Kumpulkan semua string foto (data:) di dalam `value`. */
export function collectPhotoData(value: any): string[] {
  const found: string[] = [];
  mapStrings(value, s => { if (isPhotoData(s)) found.push(s); return s; }, 'data:');
  return found;
}

/**
 * Ganti setiap foto base64 dengan penanda fotoref:<id>. `onPhoto` dipanggil untuk setiap foto
 * (id + isi) supaya pemanggil bisa menyimpannya ke koleksi `fotos`.
 */
export function externalizePhotos(value: any, onPhoto: (id: string, data: string) => void): any {
  return mapStrings(value, s => {
    if (!isPhotoData(s)) return s;
    const id = photoIdFor(s);
    onPhoto(id, s);
    return REF_PREFIX + id;
  }, 'data:');
}

/**
 * Ganti setiap penanda fotoref:<id> dengan isi fotonya (kalau sudah ada di `get`). Penanda yang
 * belum tersedia dibiarkan apa adanya dan dilaporkan lewat `onMissing`.
 */
export function resolvePhotos(value: any, get: (id: string) => string | undefined, onMissing: (id: string) => void): any {
  return mapStrings(value, s => {
    if (!isPhotoRef(s)) return s;
    const id = s.slice(REF_PREFIX.length);
    const data = get(id);
    if (data) return data;
    onMissing(id);
    return s;
  }, REF_PREFIX);
}

/** Ganti setiap foto base64 di dalam `value` dengan hasil `fn` (mis. versi yang dikompres). */
export function mapPhotoData(value: any, fn: (data: string) => string): any {
  return mapStrings(value, s => (isPhotoData(s) ? fn(s) : s), 'data:');
}
