# Panduan Darurat & Konteks Aplikasi e-Sarpras

> **Untuk siapa saja (AI apa pun atau developer manapun) yang membantu Nursamsi Muslim Widuri
> memperbaiki aplikasi ini saat Claude Code tidak bisa diakses.** Baca file ini dulu sebelum
> mengubah apa pun.

## Tentang aplikasi ini

- **Nama**: e-Sarpras — aplikasi pendataan sarana prasarana sekolah.
- **Sekolah**: SMA Negeri 17 Konawe (dulu bernama SMA Negeri 1 Amonggedo), NPSN 40404643.
- **Pemilik/operator**: Nursamsi Muslim Widuri, S.Pd. — Wakasek Sarpras, **non-teknis** (tidak
  bisa membaca/menulis kode sendiri). Jelaskan setiap perubahan dengan bahasa sederhana, bukan
  istilah teknis.
- **Repo GitHub**: `sman1amonggedo/sarpras-sman17konawe` (akun GitHub Gmail pemilik), branch
  `main`. Dulu di akun belajar.id `nursamsimuslim28-bit` - dipindah 12 Desember 2026.
- **Live**: https://sarpras-sman17konawe.vercel.app - project Vercel `esarpras-sman17konawe` di
  akun Vercel Gmail pemilik, deploy otomatis setiap push ke `main`. (Project Vercel lama
  `sarpras-sman17konawe` di akun belajar.id sudah dilepas alamatnya, jangan dipakai lagi.)
- **Backend**: Firebase Firestore (Web Client SDK, bukan Admin SDK), project
  **`esarpras-sman17konawe`** (akun Gmail pemilik, paket gratis Spark, database di
  `asia-southeast2` Jakarta). Konfigurasi ada di environment variables Vercel (`VITE_FIREBASE_*`)
  dan di `.env.baru.local` lokal. `.env.local` lokal masih berisi project LAMA `sman17konawe`
  (akun belajar.id, Console-nya tidak bisa dibuka karena Google mewajibkan MFA sejak Okt 2026) -
  hanya dipakai skrip `scripts/pindah-firebase.ts` untuk membaca data lama.
- **Aturan keamanan** Firestore: `firestore.rules`, deploy dengan
  `npx firebase-tools@14 --project esarpras-sman17konawe deploy --only firestore:rules`.
- **Stack**: React 19 + Vite 6 + TypeScript + Tailwind 4.

## Struktur data utama (koleksi Firestore)

| Koleksi | Isi |
|---|---|
| `asets` | Daftar aset tetap (barang) sekolah |
| `peminjamans` | Data peminjaman aset |
| `pemusnahans` | Log pemusnahan/penghapusan aset |
| `pemeliharaans` | Log pemeliharaan aset |
| `opname_2026` | Hasil Sensus Fisik BMD (opname) 2026 — data **kritis**, dasar laporan resmi ke provinsi |
| `opname_master_2026` | Daftar induk barang acuan opname, diambil verbatim dari data resmi provinsi (KIB B/C/E) |
| `bhp` | Barang Habis Pakai (ATK, dll) |
| `pengambilan_bhp` | Log pengambilan BHP |
| `keluhan` | Keluhan sarpras dari warga sekolah |
| `pengaturan` (doc `default`) | Konfigurasi sekolah (nama, NPSN, dll) |
| `pengaturan` (doc `master_ruangs`) | Daftar Master Ruangan (`daftar`) |
| `fotos` | Satu dokumen per foto (`data` = base64). Data lain hanya menyimpan penanda `fotoref:<id>` (lihat `src/fotoRefs.ts`) |
| `audit_logs` | Riwayat aktivitas (diambil 300 terbaru) |

## 🚨 Kalau Claude Code tidak bisa diakses (langganan/token habis): urutan pilihan darurat

Kode aplikasi ini standar (React/TypeScript, tersimpan di GitHub), jadi bisa dibuka/diedit tools
AI apa saja atau developer manapun — tidak ada kuncian ke Claude. Urutan prioritas yang disarankan
(dari paling aman & praktis ke yang paling belakang):

### 1. GitHub Copilot app (disarankan pertama)

Tombol **"Code" → "Open in GitHub Copilot app"** di halaman repo GitHub ini. Kelebihannya:
- **Tidak ada risiko sinkronisasi ganda** — Copilot bekerja LANGSUNG di atas repo GitHub ini
  (bukan salinan terpisah yang bisa ketinggalan versi seperti AI Studio di bawah).
- Ada jatah gratis (per akun GitHub pribadi): ±2000 saran kode/bulan + ±50 permintaan chat/agent
  premium/bulan — cukup untuk perbaikan darurat sesekali (bukan pemakaian harian). Paket gratis
  ini bahkan menyediakan pilihan model Claude Haiku 4.5, selain GPT-5 mini.
- Tidak perlu daftar akun baru — tinggal pakai akun GitHub yang sudah ada.

### 2. Google AI Studio (kalau Copilot tidak memungkinkan)

> **Sejak 12 Desember 2026 repo dipindah ke akun `sman1amonggedo`.** Project AI Studio lama tersambung
> ke repo di akun lama dan belum pernah diperiksa lagi. Jangan dipakai mengirim kode sebelum terbukti
> tersambung ke repo yang baru. Pilih opsi 1 atau 3.

Ada project AI Studio lama yang dulu **tersambung dua-arah** ke repo GitHub ini (menu
"GitHub sync" di AI Studio). **Wajib** ikuti urutan ini:

1. **Klik "Step 1: Pull changes to Google AI Studio" dulu** sebelum minta perubahan apa pun —
   supaya AI Studio bekerja dari kode TERBARU, bukan versi lama yang tertinggal jauh.
2. Baru setelah yakin perbaikannya benar, klik **"Step 2: Push changes to GitHub"**.
3. **JANGAN PERNAH klik "Push changes to GitHub" tanpa Pull dulu** — berisiko menimpa/merusak
   banyak perbaikan yang sudah dikerjakan lewat Claude Code.

### 3. Chat AI gratis apa saja + editor web GitHub (paling aman, paling manual)

Tanya AI gratis apa saja (Gemini, ChatGPT, dll — tidak perlu terhubung ke repo) untuk menuliskan
kode perbaikannya, lalu tempel manual lewat editor bawaan di github.com (ikon pensil di file yang
mau diedit, langsung di browser, gratis, tanpa instalasi apa pun). Ini paling aman karena langsung
ke sumber aslinya, tanpa risiko konflik sinkronisasi apa pun — hanya lebih manual.

### GitHub Desktop itu BUKAN AI

Opsi "Open with GitHub Desktop" di menu Code cuma aplikasi resmi GitHub untuk klik-klik
clone/commit/push tanpa command line — tidak punya kemampuan AI sendiri. Berguna sebagai
pendamping kalau sudah dapat kode perbaikan dari salah satu opsi AI di atas dan butuh cara mudah
menyimpannya. Jangan pakai "Download ZIP" untuk perbaikan — itu memutus riwayat Git dan berisiko
bentrok dengan histori commit yang sudah ada.

### Kalau salinan aplikasi (dari tools manapun di atas) tidak otomatis terhubung ke data asli

Data opname/aset sesungguhnya **tidak tersimpan di kode**, tapi di Firebase Firestore cloud
(lihat tabel koleksi di atas) — jadi bisa diakses tools AI apa pun, ASALKAN tahu kunci koneksinya.
Kunci ini sengaja TIDAK disimpan di file manapun di repo ini (repo bersifat publik, dan file
`.env.local` yang berisi kunci itu memang dikecualikan lewat `.gitignore`).

Kalau salinan aplikasi baru (dari AI Studio/Copilot/dll) tidak otomatis tersambung ke data asli,
pemilik aplikasi bisa menempelkan kunci koneksi itu sendiri di menu
**Pengaturan → "Override Konfigurasi Firebase (Opsional)"** di aplikasi manapun. Kunci itu
tersimpan aman terpisah (di catatan pribadi pemilik aplikasi, bukan di repo), atau bisa diambil
ulang kapan saja dari Firebase Console (console.firebase.google.com → project `esarpras-sman17konawe` →
Project settings → Your apps) maupun dashboard Vercel (Settings → Environment Variables).

## Aturan kerja yang disukai pemilik aplikasi (penting diikuti)

- **Jangan menebak-nebak / mengarang.** Selalu verifikasi ke sumber data asli (Firestore
  langsung, bukan asumsi) sebelum menyimpulkan sesuatu, apalagi soal data aset/opname.
  Sebelumnya sempat ada insiden "aset tampil 0" yang ternyata cuma bug tampilan lokal, bukan
  data hilang beneran — jangan langsung panik/mengambil tindakan drastis sebelum dicek ke server.
- **Jangan mengubah kode tanpa diminta eksplisit** (lihat `AGENTS.md` di repo ini — ada kata
  kunci "kerjakan" yang dipakai sebagai tanda persetujuan eksekusi di sesi Claude Code).
- **Setiap perubahan pada file Excel/Word yang dihasilkan aplikasi harus diverifikasi rumus/
  strukturnya** (bukan cuma dibuat lalu diasumsikan benar) sebelum dianggap selesai.
- Jelaskan hasil perbaikan dalam bahasa sederhana, non-teknis, ke pemilik aplikasi.

## Yang penting diketahui per 31 Desember 2026

- **Harga aset = harga TOTAL semua unit di baris itu** (`hargaPerolehan`, lihat `src/utils/hargaAset.ts`,
  commit `17c31dc`). Jangan dikalikan lagi dengan `jumlah`. Harga BHP dan RAB terpisah: itu memang harga satuan.
- **Menu Opname BMD sudah dilepas dari e-Sarpras (31 Des 2026)**. Koleksi `opname_2026` dan `opname_master_2026`
  di database e-Sarpras tidak dibaca lagi, tetapi sengaja disimpan 1-2 bulan sebagai cadangan. Koleksi `fotos`
  jangan dihapus: sebagian fotonya dipakai data aset. Kode lama menu ini ada di riwayat git (`b685d76`).
- **Opname BMD punya aplikasi sendiri**: e-BMD, repo privat `sman1amonggedo/e-bmd`, project Firebase
  `ebmd-sman17konawe`. Datanya sudah disalin dan dicocokkan. Menu BMD di e-Sarpras masih ada sampai pemilik
  setuju dilepas. Data BMD baru sebaiknya hanya diisi di e-BMD, karena kedua database tidak saling menyamakan.
- Sebelum commit: `npx tsc --noEmit` (beri `NODE_OPTIONS=--max-old-space-size=6144`) dan `npx vite build`.
- Kalau versi baru rusak: Vercel → Deployments → versi sebelumnya → Instant Rollback.

## Ringkasan perubahan lama (sampai 21 September 2026)

Riwayat lengkap ada di `git log`, tapi ringkasan yang relevan untuk konteks cepat:

**Hari ini (21 Sep 2026) — perbaikan darurat, penyempurnaan form opname, & persiapan berbagi aplikasi:**
1. **`e134959`** — Perbaiki bug kritis: sebelumnya kalau koneksi ke Firestore gagal sesaat
   (mis. internet putus pas reload halaman), aplikasi salah mengira "gagal ambil data" sebagai
   "datanya memang kosong", lalu menimpa cache lokal dengan data kosong — aset sempat tampil "0"
   padahal data di server aman. Sekarang kegagalan fetch ditandai eksplisit (`null`) dan tidak
   lagi menimpa cache lokal; `mergeById` di `src/api.ts` sekarang melakukan merge asli
   berdasarkan ID, bukan sekadar "ganti semua kalau remote adalah array".
2. **`1c8f441`** — Kolom "Kode Stiker" di form Opname (`src/components/OpnameTab.tsx`) sekarang
   terisi otomatis dengan format standar `KIB/Register/1/KondisiKode/Tahun` sebagai data
   sungguhan yang bisa diedit (dulu cuma placeholder abu-abu/contoh).
3. **`1ef2ce2`** — Segmen kondisi pada Kode Stiker (`B`/`KB`/`RB` = Baik/Rusak Ringan/Rusak
   Berat, kode resmi yang sama dipakai di laporan sensus) sekarang otomatis mengikuti kondisi
   barang yang benar-benar dipilih operator (termasuk kondisi per-unit untuk barang >1 unit,
   diambil dari yang paling parah), dan tidak menimpa kode yang sudah diedit manual.
4. **`506f7b2`** — Field baru **"Lokasi Tanda Tangan"** di Pengaturan (`pengaturan.lokasiTandaTangan`).
   Sebelumnya kata "Amonggedo" (nama kecamatan sekolah ini) hardcode langsung di ±18 tempat
   sebagai lokasi tanda tangan dokumen resmi (format "&lt;Lokasi&gt;, &lt;tanggal&gt;") — kalau aplikasi
   ini di-copy sekolah lain, semua dokumennya akan tetap salah tertulis "Amonggedo". Sekarang bisa
   diatur lewat Pengaturan, dengan fallback ke "Amonggedo" supaya tidak ada perubahan sama sekali
   untuk sekolah ini selama field-nya belum diisi. Lihat juga bagian "Membagikan aplikasi ini ke
   sekolah lain" di bawah.
5. **`9ef00d1`** — Tambah sistem **sinkronisasi offline-first** yang sesungguhnya (antrian otomatis
   + notifikasi akurat). Lihat bagian "Arsitektur: sinkronisasi offline-first" di bawah untuk detail
   teknisnya - penting dibaca sebelum menyentuh fungsi simpan/hapus data mana pun di `src/api.ts`.

**Sesi-sesi sebelumnya (18 Sep 2026 dan sebelumnya) — fitur Opname Fisik BMD 2026:**
- Form opname mendukung data acuan verbatim dari file resmi provinsi (KIB B/C/E), dengan filter
  Kondisi/Tahun/Ditemukan-Tidak, nomor urut sesuai dokumen resmi, dan badge jumlah item hasil
  filter.
- Kondisi bisa diisi per-unit kalau 1 baris punya >1 unit fisik (kondisi keseluruhan = yang
  paling parah di antara unit-unitnya).
- Field Merek/Type, info panel (Letak/Lokasi, Kondisi Bangunan, Asal Usul, Harga Perolehan, dll)
  ditambahkan agar operator opname tidak kehilangan data penting yang sebenarnya sudah ada.
- Laporan sensus (docx & xlsx, di-generate lewat `src/utils/opnameLaporanExport.ts`) disamakan
  strukturnya dengan format baku 6-tabel dari provinsi, termasuk merge sel Unit Kerja dan hanya
  menampilkan KIB sesuai data yang benar-benar ada (B/C/E, bukan A/D/F kosong).
- Nama sekolah pada laporan Opname 2026 khusus memakai nama lama "SMA Negeri 1 Amonggedo"
  (bukan nama baru "SMA Negeri 17 Konawe" yang dipakai di bagian aplikasi lainnya).

## Arsitektur: penyimpanan offline-first (sejak `dd53740`, foto terpisah sejak `8578b01`)

Pemilik aplikasi minta: tetap bisa dipakai walau offline (HP untuk foto/input, laptop untuk olah
data), data tidak boleh hilang, dan TIDAK mau lagi data disimpan di localStorage (dulu penuh dan
membuat "Gagal menyimpan aset").

1. **Data utama disimpan oleh SDK Firestore di IndexedDB** (`persistentLocalCache`, tanpa batas
   ukuran, di `src/firebaseClient.ts`). Saat offline data dibaca dari IndexedDB, perubahan diantre
   SDK di IndexedDB dan otomatis terkirim saat online (walau aplikasi sempat ditutup).
2. `src/store.ts` = salinan di memori + listener `onSnapshot` (hanya menerima perubahan; TIDAK ada
   lagi unduh ulang seluruh data tiap 30 detik). Semua tulis lewat `writeDoc()` / `removeDoc()`:
   mengembalikan `true` kalau server membalas dalam 4 detik, `false` = tersimpan di perangkat dan
   menunggu sinkron.
3. `src/api.ts` menjaga bentuk API lama untuk komponen; fungsi simpan/hapus mengembalikan
   `SyncedArray<T>` (`.synced`) untuk `alertSaveResult()` di `App.tsx`.
4. **Foto**: `writeDoc()` memindahkan setiap string `data:...` ke koleksi `fotos` (id dihitung dari
   isinya, tidak dobel; >±370 KB dikecilkan dulu) dan menggantinya dengan `fotoref:<id>`. Saat dibaca,
   `getList()` mengganti penanda itu dengan isi foto (dari cache perangkat; server hanya sekali).
5. `src/syncQueue.ts` hanya penghitung di memori untuk `SyncStatusBadge`.
6. localStorage hanya untuk hal kecil (peran admin, operator aktif, satuan kustom, draf dokumen) dan
   daftar ruangan lokal SEBELUM ada daftar resmi di server. Arsip snapshot bulanan (Laporan) di
   IndexedDB lewat `src/localDb.ts`. Data localStorage versi lama dipindah otomatis satu kali
   (`migrateLegacy*` di `store.ts`).

**Kalau menambah fungsi simpan/hapus data baru**: pakai `saveItem`/`deleteItem` di `src/api.ts`
(atau `store.writeDoc`) - jangan panggil `setDoc` Firestore langsung, dan jangan simpan data ke
localStorage. Kalau menambah koleksi baru, daftarkan juga di `firestore.rules`.

**Pindah data antar project**: `npx tsx scripts/pindah-firebase.ts` (lama = `.env.local`, baru =
`.env.baru.local`), opsi `--hitung`, `--hanya=koleksi1,koleksi2`, `--tanpa-timpa`. Jatah gratis
Firestore di-reset tiap tengah malam waktu Pasifik = pukul 16.00 WITA.

## Kalau pemilik aplikasi minta ini dibagikan/di-copy untuk sekolah lain

Pemilik aplikasi pernah menanyakan ini — kode aplikasi ini standar dan BOLEH
dibagikan/di-copy untuk sekolah lain, tapi ada beberapa hal yang wajib disiapkan dulu:

**Sudah bisa diatur lewat menu Pengaturan (tidak perlu ubah kode):**
- Nama Sekolah, NPSN, Alamat, Kepala Sekolah, Wakasek Sarpras, dan (sejak `506f7b2`) **Lokasi
  Tanda Tangan Dokumen**.

**Masih perlu disiapkan manual oleh sekolah yang baru (bukan bug, memang harus beda per sekolah):**
1. **Firebase project sendiri** — Firestore terpisah, bukan numpang ke project `esarpras-sman17konawe`
   milik sekolah ini. Deploy juga `firestore.rules` yang sama ke project baru itu.
2. **Deployment/hosting sendiri** (mis. akun Vercel sendiri) dengan `.env.local` / environment
   variables terisi konfigurasi Firebase project baru itu (lihat pola di `.env.example`).
3. **Data induk opname (KIB B/C/E) sekolah itu sendiri** — koleksi `opname_master_2026` harus
   diisi data aset sekolah baru, bukan data SMA Negeri 17 Konawe.

**Masih hardcode khusus sekolah ini (belum digeneralisasi, kalau suatu saat perlu):**
- `NAMA_SEKOLAH_OPNAME` di `src/utils/opnameLaporanExport.ts` — literal `'SMA Negeri 1 Amonggedo'`,
  dipakai khusus untuk laporan Opname 2026 sesuai permintaan eksplisit pemilik aplikasi (nama lama
  sekolah ini untuk keperluan sensus BMD provinsi). Untuk sekolah lain, ini perlu diubah manual di
  kode atau dijadikan field Pengaturan juga kalau dibutuhkan.

## Kalau butuh bantuan lebih jauh

Jelaskan ke pemilik aplikasi bahwa perubahan sudah di-commit & di-push ke GitHub (sebutkan hash
commit-nya), dan Vercel akan otomatis men-deploy ulang. Kalau ragu, jangan buru-buru klik
"Push"/"Deploy" apa pun sebelum benar-benar yakin — lebih baik tanya dulu ke pemiliknya.
