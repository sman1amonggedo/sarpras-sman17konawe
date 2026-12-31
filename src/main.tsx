import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { mulaiSimpananAplikasi } from './simpananAplikasi';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Minta penyimpanan permanen: data offline (IndexedDB) yang belum terkirim tidak boleh
// dihapus otomatis oleh browser saat memori HP menipis. Di Chrome biasanya langsung
// dikabulkan bila aplikasi dipasang ke layar utama / sering dibuka.
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persisted()
    .then((sudah) => (sudah ? true : navigator.storage.persist()))
    .then((ok) => console.log('Penyimpanan permanen:', ok ? 'aktif' : 'belum diizinkan browser'))
    .catch(() => {});
}

// Simpan file aplikasi di perangkat supaya bisa dibuka tanpa internet (service worker)
mulaiSimpananAplikasi();
