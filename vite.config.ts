import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {createHash} from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

// Setelah build: tulis daftar semua file hasil build ke dist/sw.js, supaya service worker
// menyimpannya sejak kunjungan pertama (aplikasi bisa offline setelah sekali dibuka online).
function isiDaftarOffline(): Plugin {
  let outDir = '';
  return {
    name: 'isi-daftar-offline',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) return; // build gagal sebelum file ditulis
      const files = fs.readdirSync(outDir, {recursive: true, withFileTypes: true})
        .filter(d => d.isFile())
        .map(d => path.relative(outDir, path.join(d.parentPath, d.name)).replace(/\\/g, '/'))
        .filter(f => f !== 'sw.js' && !f.startsWith('server.cjs') && !f.endsWith('.map'))
        .sort();
      const sw = fs.readFileSync(swPath, 'utf8');
      const hash = createHash('sha256').update(sw);
      for (const f of files) hash.update(f).update(fs.readFileSync(path.join(outDir, f)));
      const daftar = files.map(f => JSON.stringify(f === 'index.html' ? '/' : `/${f}`)).join(', ');
      const hasil = sw
        .replace('__VERSI_BUILD__', hash.digest('hex').slice(0, 12))
        .replace('/*__DAFTAR_FILE__*/', () => daftar);
      if (hasil.includes('__VERSI_BUILD__') || hasil.includes('__DAFTAR_FILE__')) {
        throw new Error('sw.js: daftar file offline gagal diisi');
      }
      fs.writeFileSync(swPath, hasil);
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), isiDaftarOffline()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
