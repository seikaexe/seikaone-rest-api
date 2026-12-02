import { Play } from 'lucide-react';

type Source = { kind: 'youtube'; src: string } | { kind: 'file'; src: string } | null;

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
  if (id) return /^[A-Za-z0-9_-]{6,15}$/.test(id) ? { kind: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0` } : null;
  return /\.(mp4|webm|ogg|mov|m4v)$/i.test(u.pathname) ? { kind: 'file', src: u.href } : null;
}

export function HeroVideo({ url }: { url: string }) {
  const video = url ? parseVideo(url) : null;
  return (
    <div className="hero-video" data-empty={video ? undefined : 'true'}>
      {video?.kind === 'youtube' && <iframe src={video.src} title="Video Seika One" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
      {video?.kind === 'file' && <video src={video.src} controls playsInline preload="metadata" />}
      {!video && (
        <div className="hero-video-empty">
          <span><Play size={26} strokeWidth={3} fill="currentColor" /></span>
          <strong>Video segera hadir</strong>
        </div>
      )}
    </div>
  );
}
