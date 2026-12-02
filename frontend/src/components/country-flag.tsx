import { Globe } from 'lucide-react';

interface CountryFlagProps {
  code: string | undefined | null;
  size?: number;
}

/** SVG flag (flag-icons). Emoji flags render as letters on Windows, so they are not used here. */
export function CountryFlag({ code, size = 14 }: CountryFlagProps) {
  const cc = code?.trim().toLowerCase();
  if (!cc || !/^[a-z]{2}$/.test(cc)) {
    return <Globe size={size} aria-hidden="true" style={{ flexShrink: 0, color: 'var(--fk-muted)' }} />;
  }
  return (
    <span
      className={`fi fi-${cc}`}
      aria-hidden="true"
      style={{
        width: Math.round((size * 4) / 3),
        height: size,
        lineHeight: `${size}px`,
        flexShrink: 0,
        borderRadius: 2,
        boxShadow: '0 0 0 1px var(--fk-card-border)',
      }}
    />
  );
}
