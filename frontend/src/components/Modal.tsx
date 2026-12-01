import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  /** false = tap di luar modal tidak menutup (dipakai form panjang agar ketikan tidak hilang). */
  closeOnBackdrop?: boolean;
  wide?: boolean;
  /** Tampilan neobrutalism: border tebal, bayangan keras, tombol timbul. */
  neo?: boolean;
}

export function Modal({ open, onClose, label, children, closeOnBackdrop = true, wide = false, neo = false }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Simpan onClose terbaru di ref. Sebelumnya `onClose` ada di dependensi efek: pemanggil yang memberi
  // `() => setOpen(false)` membuat efek berjalan ulang di SETIAP ketikan, fokus dikembalikan ke tombol lalu
  // dilempar ke input pertama, sehingga keyboard menutup/pindah kolom di tengah mengetik.
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    // Layar sentuh: jangan langsung fokus ke input (keyboard muncul dan menutupi form). Fokus ke dialog saja.
    const touch = window.matchMedia?.('(pointer: coarse)').matches;
    const first = touch ? null : ref.current?.querySelector<HTMLElement>('input,textarea,select,button');
    (first ?? ref.current)?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
      prev?.focus?.({ preventScroll: true });
    };
  }, [open]); // hanya saat dibuka/ditutup

  if (!open) return null;
  // Dirender lewat portal ke <body>: popup tidak lagi terjebak di dalam kartu/animasi halaman (elemen ber-transform membuat
  // position:fixed menempel ke kartu itu, bukan ke layar), jadi selalu tepat di tengah layar dan bisa di-scroll.
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => closeOnBackdrop && e.target === e.currentTarget && onClose()}>
      <div className={`modal glass${wide ? ' modal-wide' : ''}${neo ? ' modal-neo' : ''}`} role="dialog" aria-modal="true" aria-label={label} ref={ref} tabIndex={-1}>{children}</div>
    </div>,
    document.body,
  );
}
