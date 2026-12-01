import { useState } from 'react';
import { Megaphone, MessageCircle, Sparkles } from 'lucide-react';
import { Modal } from './Modal';
import { CHANNEL_URL, GROUP_URL } from '../config';

const SEEN_KEY = 'seika-welcome-seen';
const wasSeen = () => { try { return sessionStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } };

// Muncul di halaman pertama setiap kali web dibuka (sekali per kunjungan, tidak berulang saat pindah halaman).
export function WelcomePopup() {
  const [open, setOpen] = useState(() => !wasSeen() && !window.location.pathname.startsWith('/auth/callback'));
  const close = () => { try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* storage diblokir */ } setOpen(false); };
  const link = (url: string, icon: JSX.Element, text: string, cls: string) => url
    ? <a className={`btn ${cls}`} href={url} target="_blank" rel="noopener noreferrer">{icon} {text}</a>
    : <button className={`btn ${cls}`} disabled title="Tautan belum diatur">{icon} {text}</button>;
  return (
    <Modal open={open} onClose={close} label="Selamat datang di Seika One" neo>
      <div className="wl-badge"><Sparkles size={14} strokeWidth={2.8} /> Selamat datang</div>
      <h3 className="wl-title">Seika One</h3>
      <p className="wl-text">Platform REST API untuk kebutuhan scraper dan downloader. Daftar, buat API key, lalu panggil endpoint lewat header <code>X-API-Key</code>.</p>
      <ul className="wl-list">
        <li><b>API key</b> sendiri, bisa dibuat dan dicabut kapan saja</li>
        <li><b>Dashboard</b> pemakaian, grafik traffic, dan request log</li>
        <li><b>Paket</b> Free sampai Enterprise dengan limit harian berbeda</li>
        <li><b>Dokumentasi</b> lengkap dengan contoh kode</li>
      </ul>
      <div className="wl-links">
        {link(CHANNEL_URL, <Megaphone size={15} />, 'Official Channel', 'btn-yellow')}
        {link(GROUP_URL, <MessageCircle size={15} />, 'Support Group', 'btn-blue')}
      </div>
      <div className="modal-actions"><button className="btn btn-dark" onClick={close}>Mulai</button></div>
    </Modal>
  );
}
