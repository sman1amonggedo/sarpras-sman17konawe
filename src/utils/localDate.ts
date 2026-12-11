// Tanggal "YYYY-MM-DD" menurut jam perangkat (WITA), bukan UTC.
// new Date().toISOString() memakai UTC, sehingga antara pukul 00.00-08.00 WITA tanggalnya mundur sehari.
export const localDate = (d: Date = new Date()): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
