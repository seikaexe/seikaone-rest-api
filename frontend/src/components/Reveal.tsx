import { useEffect, useRef, useState, type ReactNode } from 'react';

interface RevealProps {
  /** true = terbuka (turun dari atas ke bawah), false = menutup naik ke atas lalu memanggil onHidden. */
  show?: boolean;
  onHidden?: () => void;
  className?: string;
  children: ReactNode;
}

// Membuka/menutup panel dengan transisi tinggi yang halus (grid 0fr -> 1fr), bukan muncul tiba-tiba seperti popup.
// Dibuka satu frame setelah dipasang supaya transisi benar-benar terlihat.
export function Reveal({ show = true, onHidden, className = '', children }: RevealProps) {
  const [open, setOpen] = useState(false);
  const hidden = useRef(onHidden);
  useEffect(() => { hidden.current = onHidden; });

  useEffect(() => {
    if (show) {
      let b = 0;
      const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setOpen(true)); });
      return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
    }
    setOpen(false);
    const t = window.setTimeout(() => hidden.current?.(), 560);
    return () => window.clearTimeout(t);
  }, [show]);

  return (
    <div className={`reveal${open ? ' open' : ''} ${className}`.trim()}>
      <div className="reveal-clip">{children}</div>
    </div>
  );
}
