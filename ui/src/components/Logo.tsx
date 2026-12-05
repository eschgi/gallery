/** Shoebox's logo: the box with a photo and a day's calendar page in it, as `app/icons/icon.svg` draws it. */
export function Logo({ size }: { size: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="32 12 448 448" width={size} height={size} aria-hidden>
      <rect x="150" y="60" width="300" height="72" rx="24" fill="#b97f42" transform="rotate(16 300 96)" />
      <rect x="84" y="214" width="344" height="64" rx="18" fill="#7a4d22" />
      <g transform="rotate(-12 196 230)">
        <rect x="112" y="96" width="168" height="200" rx="18" fill="#f5f5f6" />
        <rect x="128" y="112" width="136" height="120" rx="10" fill="#6ea8fe" />
        <circle cx="234" cy="140" r="16" fill="#fbbf24" />
        <path
          d="M128 210 L170 168 Q178 160 186 168 L230 212 L246 196 Q254 188 262 196 L264 198 V232 H128 Z"
          fill="#1d4ed8"
        />
      </g>
      <g transform="rotate(9 330 230)">
        <rect x="254" y="104" width="160" height="210" rx="18" fill="#ffffff" />
        <rect x="254" y="104" width="160" height="48" rx="18" fill="#2563eb" />
        <rect x="254" y="132" width="160" height="20" fill="#2563eb" />
        <rect x="270" y="168" width="24" height="24" rx="6" fill="#cfe0ff" />
        <rect x="306" y="168" width="24" height="24" rx="6" fill="#cfe0ff" />
        <rect x="342" y="168" width="24" height="24" rx="6" fill="#fbbf24" />
        <rect x="378" y="168" width="24" height="24" rx="6" fill="#cfe0ff" />
        <rect x="270" y="204" width="24" height="24" rx="6" fill="#cfe0ff" />
        <rect x="306" y="204" width="24" height="24" rx="6" fill="#cfe0ff" />
        <rect x="342" y="204" width="24" height="24" rx="6" fill="#cfe0ff" />
      </g>
      <rect x="64" y="252" width="384" height="196" rx="30" fill="#d29b5c" />
      <rect x="64" y="252" width="384" height="36" rx="18" fill="#c4894a" />
      <rect x="188" y="326" width="136" height="64" rx="14" fill="#f5e6d0" />
      <rect x="204" y="342" width="28" height="32" rx="7" fill="#6ea8fe" />
      <rect x="242" y="342" width="28" height="32" rx="7" fill="#fbbf24" />
      <rect x="280" y="342" width="28" height="32" rx="7" fill="#2563eb" />
    </svg>
  );
}
