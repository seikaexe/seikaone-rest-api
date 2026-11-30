import { useEffect, useState } from 'react';
import { Cog, Hammer, RefreshCw, ShieldCheck, Wrench } from 'lucide-react';

// Obeng (lucide belum punya ikon obeng): digambar sendiri supaya bisa ikut beranimasi.
const Screwdriver = ({ size = 38 }: { size?: number }) => (
  <svg className="maintenance-screwdriver" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 21l3.2-.9L16 10.4 13.6 8 3.9 17.8z" />
    <path d="M13.6 8l1.7-1.7a1.5 1.5 0 0 1 2.1 0l.3.3a1.5 1.5 0 0 1 0 2.1L16 10.4" />
    <path d="M18.5 3.5l2 2M20.5 3.5l-2 2" />
  </svg>
);

const pad = (n: number) => String(n).padStart(2, '0');
function remaining(eta: string | null | undefined, now: number): string | null {
  if (!eta) return null;
  const ms = Date.parse(eta) - now;
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return 'Sebentar lagi selesai';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return `${d > 0 ? `${d} hari ` : ''}${pad(h)}:${pad(m)}:${pad(s % 60)}`;
}

const STEPS = [
  { icon: ShieldCheck, label: 'Pemeriksaan sistem' },
  { icon: Cog, label: 'Optimalisasi layanan' },
  { icon: Hammer, label: 'Penyempurnaan fitur' },
] as const;

export function MaintenanceScreen({ message, eta }: { message?: string; eta?: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!eta) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [eta]);
  const left = remaining(eta, now);

  return (
    <div className="maintenance-screen">
      <div className="maintenance-panel">
        <div className="maintenance-brand"><span className="maintenance-brand-mark">S</span><span>SEIKA ONE</span></div>
        <div className="maintenance-illustration" aria-hidden="true">
          <span className="maintenance-orbit maintenance-orbit-one" />
          <span className="maintenance-orbit maintenance-orbit-two" />
          <Cog className="maintenance-cog" size={76} strokeWidth={1.25} />
          <Cog className="maintenance-cog maintenance-cog-small" size={34} strokeWidth={1.5} />
          <Wrench className="maintenance-wrench" size={42} strokeWidth={1.7} />
          <Hammer className="maintenance-hammer" size={34} strokeWidth={1.7} />
          <span className="maintenance-driver-wrap"><Screwdriver /></span>
          <i className="maintenance-spark maintenance-spark-a" /><i className="maintenance-spark maintenance-spark-b" /><i className="maintenance-spark maintenance-spark-c" />
        </div>
        <span className="maintenance-status"><i /> PEMELIHARAAN BERLANGSUNG</span>
        <h1>Sedang menyiapkan sesuatu yang lebih baik.</h1>
        <p>{message || 'Kami sedang melakukan peningkatan sistem agar Seika One tetap cepat, stabil, dan nyaman digunakan.'}</p>

        {left && (
          <div className="maintenance-eta" role="timer" aria-live="off">
            <span>Perkiraan selesai</span>
            <strong>{left}</strong>
          </div>
        )}

        <div className="maintenance-progress" role="progressbar" aria-label="Pemeliharaan sedang berlangsung"><span /></div>
        <div className="maintenance-tasks">
          {STEPS.map(({ icon: Icon, label }, i) => (
            <span key={label} style={{ animationDelay: `${i * 1.6}s` }}><Icon size={14} /> {label}</span>
          ))}
        </div>
        <small className="maintenance-live"><RefreshCw size={11} /> Mengecek status otomatis, halaman ini terbuka kembali sendiri setelah layanan siap.</small>
        <small>Terima kasih sudah menunggu.</small>
      </div>
    </div>
  );
}
