import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface NeoSelectOption { id: string; label: string }

// Dropdown bertema neobrutalism, pengganti <select> bawaan browser (border tebal, bayangan keras, pilihan menonjol).
export function NeoSelect({ value, options, onChange, label }: { value: string; options: NeoSelectOption[]; onChange: (id: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = options.find((o) => o.id === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <div className={`neo-select${open ? ' is-open' : ''}`} ref={root}>
      <button type="button" className="neo-select-btn" aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} aria-label={label} onClick={() => setOpen((v) => !v)}>
        <span>{current?.label}</span>
        <ChevronDown size={16} strokeWidth={3} aria-hidden="true" />
      </button>
      {open && (
        <ul className="neo-select-list" id={listId} role="listbox" aria-label={label}>
          {options.map((o) => (
            <li key={o.id} role="option" aria-selected={o.id === value}>
              <button type="button" className={o.id === value ? 'on' : ''} onClick={() => { onChange(o.id); setOpen(false); }}>
                <span>{o.label}</span>
                {o.id === value && <Check size={15} strokeWidth={3.2} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
