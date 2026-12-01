export interface NeoChoiceOption { id: string; label: string; tone?: string }

// Pilihan satu dari beberapa (mis. paket) berupa tombol timbul neobrutalism, pengganti <select> bawaan browser.
export function NeoChoice({ value, options, onChange, label, disabled = false }: { value: string; options: NeoChoiceOption[]; onChange: (id: string) => void; label: string; disabled?: boolean }) {
  return (
    <div className="neo-choice" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} disabled={disabled}
          className={`neo-chip${value === o.id ? ' on' : ''} tone-${o.tone ?? 'plain'}`} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
