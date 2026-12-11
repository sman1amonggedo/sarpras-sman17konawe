# Salin data opname_2026 dari project Firebase lama ke project baru, tanpa menimpa data yang
# sudah ada di project baru. Dijalankan oleh Task Scheduler Windows (tugas "eSarpras-SalinOpname").
# Kalau jatah baca project lama belum pulih, dicoba lagi tiap 30 menit (maks. 4 kali).
# Hasilnya dicatat di salin-opname.log (folder e-sarpras).

$proyek = Split-Path -Parent $PSScriptRoot
Set-Location $proyek
$log = Join-Path $proyek 'salin-opname.log'

for ($i = 1; $i -le 4; $i++) {
  "=== Percobaan $i : $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===" | Out-File $log -Append -Encoding utf8
  cmd /c "npx.cmd tsx scripts/pindah-firebase.ts --hanya=opname_2026 --tanpa-timpa >> salin-opname.log 2>&1"
  if ($LASTEXITCODE -eq 0) {
    "=== BERHASIL : $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===" | Out-File $log -Append -Encoding utf8
    exit 0
  }
  "=== Gagal (kode $LASTEXITCODE), dicoba lagi 30 menit lagi ===" | Out-File $log -Append -Encoding utf8
  if ($i -lt 4) { Start-Sleep -Seconds 1800 }
}
"=== GAGAL setelah 4 percobaan ===" | Out-File $log -Append -Encoding utf8
exit 1
