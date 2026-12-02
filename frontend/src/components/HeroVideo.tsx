import { useEffect, useRef } from 'react';
import { Play } from 'lucide-react';

type Source = { kind: 'youtube'; src: string; id?: string } | { kind: 'file'; src: string } | null;

// Mengenali link YouTube (watch, youtu.be, shorts, embed) atau file video langsung. Selain https dianggap tidak valid.
export function parseVideo(raw: string): Source {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id = '';
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0] ?? '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v') ?? '';
    else { const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?]+)/); id = m?.[1] ?? ''; }
  }
  if (id) return /^[A-Za-z0-9_-]{6,15}$/.test(id) ? { kind: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&loop=1&playlist=${id}&controls=0&disablekb=1&fs=0&modestbranding=1&playsinline=1&rel=0&enablejsapi=1`, id } : null;
  return /\.(mp4|webm|ogg|mov|m4v)$/i.test(u.pathname) ? { kind: 'file', src: u.href } : null;
}

const GESTURES = ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll'] as const;

// Jalankan fn saat autoplay bersuara ditolak browser: tunggu interaksi pertama di halaman, lalu panggil fn.
function onFirstGesture(fn: () => void) {
  const run = () => { GESTURES.forEach((e) => window.removeEventListener(e, run)); fn(); };
  GESTURES.forEach((e) => window.addEventListener(e, run, { passive: true }));
  return () => GESTURES.forEach((e) => window.removeEventListener(e, run));
}

export function HeroVideo({ url }: { url: string }) {
  const video = url ? parseVideo(url) : null;
  const fileRef = useRef<HTMLVideoElement>(null);
  const ytRef = useRef<HTMLIFrameElement>(null);
  const kind = video?.kind;

  // Video file: coba putar dengan suara; jika diblokir browser, putar muted lalu aktifkan suara saat interaksi pertama.
  useEffect(() => {
    if (kind !== 'file') return;
    const v = fileRef.current;
    if (!v) return;
    let off = () => {};
    v.muted = false;
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(() => {});
      off = onFirstGesture(() => { v.muted = false; v.play().catch(() => { v.muted = true; }); });
    });
    return () => { off(); v.pause(); };
  }, [kind, video?.src]);

  // YouTube: autoplay selalu dimulai muted (aturan browser), suara dinyalakan saat interaksi pertama lewat IFrame API.
  useEffect(() => {
    if (kind !== 'youtube') return;
    const send = (func: string, args: unknown[] = []) =>
      ytRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
    const t = window.setTimeout(() => send('playVideo'), 800);
    const off = onFirstGesture(() => { send('unMute'); send('setVolume', [100]); send('playVideo'); });
    return () => { window.clearTimeout(t); off(); };
  }, [kind, video?.src]);

  return (
    <div className="hero-video" data-empty={video ? undefined : 'true'} onContextMenu={(e) => e.preventDefault()}>
      {video?.kind === 'youtube' && <iframe ref={ytRef} src={video.src} title="Video Seika One" tabIndex={-1} allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin" />}
      {video?.kind === 'file' && <video ref={fileRef} src={video.src} autoPlay loop playsInline preload="auto" tabIndex={-1} disablePictureInPicture disableRemotePlayback controlsList="nodownload nofullscreen noremoteplayback" />}
      {!video && (
        <div className="hero-video-empty">
          <span><Play size={26} strokeWidth={3} fill="currentColor" /></span>
          <strong>Video segera hadir</strong>
        </div>
      )}
    </div>
  );
}
