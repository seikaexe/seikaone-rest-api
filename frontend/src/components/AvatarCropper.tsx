import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';

export const AVATAR_SIZE = 256;
export const AVATAR_MAX_CHARS = 200_000; // batas server: ~150 KB setelah decode
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

interface Props {
  file: File;
  busy?: boolean;
  onCancel: () => void;
  onSave: (dataUrl: string) => void | Promise<void>;
  onError: (message: string) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// Cropper foto profil: geser dengan jari/mouse, cubit atau slider untuk zoom. Hasil crop persis sama dengan lingkaran yang terlihat.
export function AvatarCropper({ file, busy = false, onCancel, onSave, onError }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [frame, setFrame] = useState(280);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const zoomRef = useRef(zoom);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url); setNat(null); setZoom(1); setOff({ x: 0, y: 0 });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setFrame(el.clientWidth || 280);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Skala dasar: sisi terpendek foto pas dengan bingkai (cover). zoom mengalikan skala ini.
  const base = nat ? frame / Math.min(nat.w, nat.h) : 1;
  const scale = base * zoom;

  const limit = useCallback((z: number, x: number, y: number) => {
    if (!nat) return { x: 0, y: 0 };
    const s = (frame / Math.min(nat.w, nat.h)) * z;
    const mx = Math.max(0, (nat.w * s - frame) / 2);
    const my = Math.max(0, (nat.h * s - frame) / 2);
    return { x: clamp(x, -mx, mx), y: clamp(y, -my, my) };
  }, [nat, frame]);

  const setZoomKeep = useCallback((z: number) => {
    const nz = clamp(z, MIN_ZOOM, MAX_ZOOM);
    setZoom(nz);
    setOff((o) => limit(nz, o.x, o.y));
  }, [limit]);

  // Bingkai berubah ukuran (rotasi layar): rapikan posisi agar foto tetap menutupi bingkai.
  useEffect(() => { setOff((o) => limit(zoom, o.x, o.y)); }, [frame, limit, zoom]);

  // Scroll mouse = zoom (listener native supaya bisa preventDefault).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); setZoomKeep(zoomRef.current * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoomKeep]);

  const onDown = (e: React.PointerEvent) => {
    stageRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setDragging(true);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom };
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, cur);
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch.current.dist > 0) setZoomKeep(pinch.current.zoom * (dist / pinch.current.dist));
      return;
    }
    const dx = cur.x - prev.x, dy = cur.y - prev.y;
    setOff((o) => limit(zoom, o.x + dx, o.y + dy));
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) setDragging(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step = 12;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const m = moves[e.key];
    if (m) { e.preventDefault(); setOff((o) => limit(zoom, o.x + m[0], o.y + m[1])); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoomKeep(zoom * 1.1); }
    else if (e.key === '-') { e.preventDefault(); setZoomKeep(zoom / 1.1); }
  };

  const reset = () => { setZoom(1); setOff({ x: 0, y: 0 }); };

  const save = async () => {
    const img = imgRef.current;
    if (!img || !nat) return;
    try {
      const sw = frame / scale;
      const sx = clamp(nat.w / 2 - (frame / 2 + off.x) / scale, 0, Math.max(0, nat.w - sw));
      const sy = clamp(nat.h / 2 - (frame / 2 + off.y) / scale, 0, Math.max(0, nat.h - sw));
      const canvas = document.createElement('canvas');
      canvas.width = AVATAR_SIZE; canvas.height = AVATAR_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Browser tidak mendukung pemrosesan foto');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, Math.min(sw, nat.w), Math.min(sw, nat.h), 0, 0, AVATAR_SIZE, AVATAR_SIZE);
      for (const q of [0.88, 0.75, 0.55]) {
        const url = canvas.toDataURL('image/jpeg', q);
        if (url.length <= AVATAR_MAX_CHARS) { await onSave(url); return; }
      }
      throw new Error('Foto terlalu besar setelah dikompres');
    } catch (err) { onError((err as Error).message); }
  };

  const imgStyle = useMemo(() => nat ? ({
    width: nat.w * scale, height: nat.h * scale,
    transform: `translate(-50%, -50%) translate(${off.x}px, ${off.y}px)`,
  }) : undefined, [nat, scale, off]);

  const pct = Math.round(((zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * 100);

  return (
    <div className="crp">
      <div className="crp-head">
        <h3>Atur foto profil</h3>
        <p className="muted small">Geser foto untuk memilih bagian yang tampil di lingkaran</p>
      </div>

      <div
        ref={stageRef}
        className={`crp-stage${dragging ? ' is-dragging' : ''}${nat ? '' : ' is-loading'}`}
        tabIndex={0}
        role="application"
        aria-label="Area crop foto profil. Geser untuk memindahkan, plus dan minus untuk zoom"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        {src && <img ref={imgRef} src={src} alt="" draggable={false} style={imgStyle} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} onError={() => onError('Foto tidak bisa dibaca, coba format JPG, PNG, atau WebP')} />}
        {!nat && <span className="crp-loading">Memuat foto…</span>}
        <span className="crp-mask" aria-hidden="true" />
        <span className="crp-grid" aria-hidden="true" />
        <span className="crp-ring" aria-hidden="true" />
      </div>

      <div className="crp-zoom">
        <button type="button" className="crp-icon" onClick={() => setZoomKeep(zoom / 1.15)} aria-label="Perkecil" disabled={zoom <= MIN_ZOOM}><Minus size={15} /></button>
        <input type="range" min={MIN_ZOOM} max={MAX_ZOOM} step="0.01" value={zoom} onChange={(e) => setZoomKeep(Number(e.target.value))} aria-label="Zoom foto" style={{ ['--p' as string]: `${pct}%` }} />
        <button type="button" className="crp-icon" onClick={() => setZoomKeep(zoom * 1.15)} aria-label="Perbesar" disabled={zoom >= MAX_ZOOM}><Plus size={15} /></button>
      </div>
      <div className="crp-meta">
        <span className="muted small">Zoom {zoom.toFixed(1)}×</span>
        <button type="button" className="crp-reset" onClick={reset} disabled={zoom === 1 && off.x === 0 && off.y === 0}><RotateCcw size={12} /> Atur ulang</button>
      </div>

      <div className="modal-actions crp-actions">
        <button type="button" className="btn btn-line" onClick={onCancel} disabled={busy}>Batal</button>
        <button type="button" className="btn btn-dark" onClick={save} disabled={busy || !nat}>{busy ? 'Menyimpan…' : 'Gunakan foto'}</button>
      </div>
    </div>
  );
}
