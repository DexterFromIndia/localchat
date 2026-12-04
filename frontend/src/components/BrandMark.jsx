export default function BrandMark({ size = 32 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="31" height="31" rx="8.5" fill="var(--logo-bg, #111827)" stroke="var(--logo-stroke, #2a3242)" />
      <path d="M8 7h4v13h8v4H8V7Z" fill="var(--logo-letter, #f4f6f8)" />
      <circle cx="24" cy="10" r="3" fill="var(--logo-signal, #3b82f6)" />
    </svg>
  );
}
