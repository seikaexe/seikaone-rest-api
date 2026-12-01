import { useState } from 'react';
import { Star } from 'lucide-react';

const WORDS = ['', 'Buruk', 'Kurang', 'Cukup', 'Bagus', 'Sangat bagus'];

// Rating bintang besar untuk form feedback; klik bintang yang sama lagi untuk mengosongkan.
export function StarRating({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="star-rating">
      <div className="star-row" role="radiogroup" aria-label="Rating (opsional)" onPointerLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button type="button" key={n} role="radio" aria-checked={value === n} aria-label={`${n} bintang`} className={`star-btn${shown >= n ? ' on' : ''}`}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(n); }} onClick={() => onChange(value === n ? 0 : n)}>
            <Star size={38} strokeWidth={2.2} />
          </button>
        ))}
      </div>
      <div className={`star-caption${shown ? ' on' : ''}`}>{shown ? `${shown}/5 · ${WORDS[shown]}` : 'Rating opsional, ketuk bintang untuk menilai'}</div>
    </div>
  );
}

// Tampilan bintang statis (daftar feedback).
export function StarsView({ value, size = 15 }: { value: number; size?: number }) {
  return (
    <span className="stars-view" role="img" aria-label={`Rating ${value} dari 5`}>
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={size} strokeWidth={2.2} className={value >= n ? 'on' : ''} />)}
    </span>
  );
}
