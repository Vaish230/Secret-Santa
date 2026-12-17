import type { SVGProps } from 'react';

export const WinterGiftIllustration = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 180 180" fill="none" aria-hidden="true" {...props}>
    <defs>
      <radialGradient id="giftGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#fde68a" stopOpacity="0.45" />
        <stop offset="100%" stopColor="#fde68a" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="boxBody" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#fff7ed" />
        <stop offset="100%" stopColor="#e2e8f0" />
      </linearGradient>
      <linearGradient id="ribbonRed" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#e11d48" />
        <stop offset="100%" stopColor="#9f1239" />
      </linearGradient>
    </defs>
    <circle cx="90" cy="96" r="76" fill="url(#giftGlow)" />
    <ellipse cx="90" cy="154" rx="54" ry="10" fill="#071330" fillOpacity="0.28" />
    {/* Box Base */}
    <rect x="38" y="72" width="104" height="78" rx="12" fill="url(#boxBody)" />
    {/* Vertical Ribbon */}
    <rect x="81" y="72" width="18" height="78" fill="url(#ribbonRed)" />
    {/* Box Lid */}
    <rect x="31" y="54" width="118" height="24" rx="8" fill="#ffffff" />
    <rect x="81" y="54" width="18" height="24" fill="url(#ribbonRed)" />
    {/* Horizontal Lid Accent */}
    <rect x="38" y="72" width="104" height="4" fill="#cbd5e1" fillOpacity="0.6" />
    {/* Bow */}
    <path
      d="M90 54C75 30 50 32 52 47C54 57 74 56 90 54Z"
      fill="url(#ribbonRed)"
    />
    <path
      d="M90 54C105 30 130 32 128 47C126 57 106 56 90 54Z"
      fill="url(#ribbonRed)"
    />
    <circle cx="90" cy="53" r="8" fill="#be123c" />
    {/* Subtle Sparkles */}
    <path d="M28 40L31 47L38 50L31 53L28 60L25 53L18 50L25 47L28 40Z" fill="#fde68a" />
    <path d="M148 34L150 39L155 41L150 43L148 48L146 43L141 41L146 39L148 34Z" fill="#bae6fd" />
  </svg>
);

export const WinterWonderlandScene = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 360 240" fill="none" aria-hidden="true" {...props}>
    <defs>
      <linearGradient id="snowSlope" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#eff6ff" />
        <stop offset="100%" stopColor="#dbeafe" />
      </linearGradient>
      <linearGradient id="pineDark" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#1e40af" />
        <stop offset="100%" stopColor="#0f2557" />
      </linearGradient>
      <linearGradient id="pineMid" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#2563eb" />
        <stop offset="100%" stopColor="#1e3a8a" />
      </linearGradient>
    </defs>

    {/* Moon & Stars */}
    <circle cx="295" cy="48" r="22" fill="#e0f2fe" fillOpacity="0.22" />
    <circle cx="295" cy="48" r="14" fill="#f8fafc" fillOpacity="0.85" />
    <circle cx="58" cy="42" r="2.2" fill="#e0f2fe" />
    <circle cx="122" cy="28" r="1.8" fill="#fde68a" />
    <circle cx="215" cy="36" r="2.5" fill="#e0f2fe" />

    {/* Distant Pine Trees */}
    <path d="M44 172L66 106L88 172H44Z" fill="url(#pineDark)" />
    <path d="M49 144L66 94L83 144H49Z" fill="url(#pineMid)" />
    <path d="M278 172L304 96L330 172H278Z" fill="url(#pineDark)" />
    <path d="M284 140L304 82L324 140H284Z" fill="url(#pineMid)" />

    {/* Cozy Executive Lodge */}
    <rect x="218" y="132" width="66" height="44" rx="4" fill="#1e293b" />
    <path d="M210 135L251 102L292 135H210Z" fill="#f8fafc" />
    <path d="M214 135L251 106L288 135H214Z" fill="#334155" />
    <rect x="230" y="144" width="14" height="14" rx="2" fill="#fbbf24" />
    <rect x="256" y="144" width="14" height="14" rx="2" fill="#fbbf24" />
    <rect x="245" y="156" width="12" height="20" rx="2" fill="#9f1239" />

    {/* Snow Ground */}
    <path d="M0 182C75 162 155 170 230 178C285 184 325 172 360 166V240H0V182Z" fill="url(#snowSlope)" />

    {/* Refined Snowman */}
    <circle cx="144" cy="156" r="28" fill="#ffffff" />
    <circle cx="144" cy="116" r="20" fill="#ffffff" />
    <circle cx="144" cy="86" r="14" fill="#ffffff" />
    {/* Top Hat */}
    <rect x="128" y="72" width="32" height="4" rx="2" fill="#0f172a" />
    <rect x="133" y="56" width="22" height="17" rx="3" fill="#0f172a" />
    <rect x="133" y="68" width="22" height="3.5" fill="#c81e3a" />
    {/* Scarf */}
    <rect x="130" y="96" width="28" height="7" rx="3.5" fill="#c81e3a" />
    <rect x="148" y="99" width="7" height="19" rx="3" fill="#a6162e" />
    {/* Face */}
    <circle cx="139" cy="84" r="1.8" fill="#0f172a" />
    <circle cx="149" cy="84" r="1.8" fill="#0f172a" />
    <path d="M144 87L155 89L144 91V87Z" fill="#f97316" />
    {/* Gift Box held by Snowman */}
    <rect x="100" y="118" width="24" height="22" rx="4" fill="#c81e3a" />
    <rect x="110" y="118" width="4" height="22" fill="#fde68a" />
    <rect x="100" y="127" width="24" height="4" fill="#fde68a" />
  </svg>
);

export const PineTreeAccent = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 80 100" fill="none" aria-hidden="true" {...props}>
    <rect x="35" y="78" width="10" height="16" rx="2" fill="#475569" />
    <path d="M12 80L40 42L68 80H12Z" fill="#1e3a8a" />
    <path d="M18 58L40 24L62 58H18Z" fill="#1d4ed8" />
    <path d="M24 38L40 10L56 38H24Z" fill="#3b82f6" />
    <circle cx="40" cy="10" r="3.5" fill="#fde68a" />
  </svg>
);
