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
      <circle cx="12" cy="12" r="11" fill="#1d9bf0" />
      <path d="M6.7 12.2l3.3 3.2 7.3-7.1" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
