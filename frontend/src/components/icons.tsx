export function Logo({ size = 28 }: { size?: number }) {
  return (
    <img
      src="/logo.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      decoding="async"
      style={{ width: size, height: size, borderRadius: '22%', objectFit: 'cover', display: 'block', flex: 'none' }}
    />
  );
}

// Centang biru verifikasi untuk Owner.
export function VerifiedBadge({ size = 18 }: { size?: number }) {
  return (
    <svg className="verified" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Owner terverifikasi" focusable="false">
      <title>Owner terverifikasi</title>
      <path fill="#1d9bf0" d="M12 1.6l2.5 1.7 3-.2 1.4 2.7 2.7 1.4-.2 3L22.9 12l-1.5 2.5.2 3-2.7 1.4-1.4 2.7-3-.2L12 22.9l-2.5-1.7-3 .2-1.4-2.7-2.7-1.4.2-3L1.1 12l1.5-2.5-.2-3 2.7-1.4 1.4-2.7 3 .2L12 1.6z" />
      <path d="M7.6 12.3l3 3 5.8-6.2" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
