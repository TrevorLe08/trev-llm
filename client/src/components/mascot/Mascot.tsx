import { cn } from '@/lib/utils';

// The banana cat of the logo (public/logo/logo.png), drawn as an SVG so it stays sharp at any size and can move:
// it blinks, the dots in its pink bubble take turns, and the sparkles twinkle. Its colors are its own, whatever the theme.
const INK = '#4a3423'; // outlines
const CSS = `
.mascot-blink { transform-box: fill-box; transform-origin: center; animation: mascot-blink 4.5s infinite; }
@keyframes mascot-blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.1); } }
.mascot-dot { animation: mascot-dot 1.4s infinite both; }
@keyframes mascot-dot { 0%, 100% { opacity: 0.25; } 30% { opacity: 1; } }
.mascot-twinkle { transform-box: fill-box; transform-origin: center; animation: mascot-twinkle 2.2s ease-in-out infinite; }
@keyframes mascot-twinkle { 0%, 100% { transform: scale(0.75); opacity: 0.6; } 50% { transform: scale(1.1); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .mascot-blink, .mascot-dot, .mascot-twinkle { animation: none; } }
`;

// a four-pointed sparkle centred on (x, y)
const star = (x: number, y: number, r: number) => `M${x} ${y - r} Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y} Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r} Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y} Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r}Z`;

export function Mascot({ className, title = 'Trev, the banana cat' }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 240 240" className={cn('size-40', className)} role="img" aria-label={title}>
      <style>{CSS}</style>
      <defs>
        <radialGradient id="mascot-banana" cx="38%" cy="35%" r="75%">
          <stop offset="0" stopColor="#FFE873" />
          <stop offset="0.6" stopColor="#FFD12E" />
          <stop offset="1" stopColor="#F0AE00" />
        </radialGradient>
        <radialGradient id="mascot-fur" cx="50%" cy="40%" r="65%">
          <stop offset="0" stopColor="#d3cfca" />
          <stop offset="1" stopColor="#a8a29b" />
        </radialGradient>
        <radialGradient id="mascot-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#d8f0ff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#d8f0ff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="mascot-screen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#bfdcf2" />
        </linearGradient>
      </defs>

      {/* ground shadow */}
      <ellipse cx="118" cy="217" rx="82" ry="9" fill="#d9c3a5" opacity="0.55" />

      {/* banana costume */}
      <path d="M116 40 C78 44 50 92 50 142 C50 188 80 214 122 214 C166 214 192 186 190 140 C188 92 158 38 116 40 Z" fill="url(#mascot-banana)" stroke={INK} strokeWidth="3.5" />
      {/* the ridge down its middle, a light streak, and brown spots */}
      <path d="M118 42 C128 58 133 72 132 86" fill="none" stroke="#d99b00" strokeWidth="3" strokeLinecap="round" />
      <path d="M74 96 C64 116 60 138 62 160" fill="none" stroke="#fff6b8" strokeWidth="6" strokeLinecap="round" opacity="0.9" />
      {[
        [172, 132, 3.2],
        [178, 156, 2.6],
        [170, 180, 3.4],
        [156, 200, 2.4],
        [62, 176, 2.6],
      ].map(([x, y, r]) => (
        <ellipse key={`${x}-${y}`} cx={x} cy={y} rx={r} ry={r * 0.8} fill="#8a5a1d" opacity="0.7" />
      ))}

      {/* stem */}
      <g transform="rotate(-18 110 26)">
        <rect x="98" y="8" width="24" height="38" rx="7" fill="#6e4122" stroke={INK} strokeWidth="3" />
        <ellipse cx="110" cy="10" rx="11" ry="4.5" fill="#9a6338" stroke={INK} strokeWidth="2.5" />
      </g>

      {/* pink bubble with dots (left) */}
      <g transform="translate(34 116) scale(0.72) translate(-48 -78)">
        <path d="M18 78 C18 62 32 52 48 52 C64 52 78 62 78 78 C78 94 64 104 48 104 C44 104 40 103 37 102 L28 112 L30 98 C22 93 18 86 18 78 Z" fill="#f7a6b8" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        {[34, 48, 62].map((x, i) => (
          <circle key={x} className="mascot-dot" cx={x} cy="78" r="4.6" fill={INK} style={{ animationDelay: `${i * 0.2}s` }} />
        ))}
      </g>

      {/* blue bubble with sparkles (right) */}
      <g transform="translate(208 120) scale(0.72) translate(-205 -104)">
        <path d="M176 104 C176 88 190 78 206 78 C222 78 234 88 234 104 C234 120 222 130 206 130 C203 130 199 129 196 128 L186 138 L188 124 C180 119 176 112 176 104 Z" fill="#aee0f7" stroke="#2c5d73" strokeWidth="4" strokeLinejoin="round" />
        <path className="mascot-twinkle" d={star(203, 103, 13)} fill="#7c5cff" stroke="#3b2a8a" strokeWidth="1.5" />
        <path className="mascot-twinkle" d={star(220, 92, 6)} fill="#ffd12e" style={{ animationDelay: '0.6s' }} />
        <path className="mascot-twinkle" d={star(219, 116, 5)} fill="#ffd12e" style={{ animationDelay: '1.1s' }} />
      </g>

      {/* headphones: the band over the top, a cup on each side of the head, the mic towards the mouth */}
      <path d="M64 88 C60 40 176 34 178 88" fill="none" stroke="#1d7f7b" strokeWidth="9" strokeLinecap="round" />
      <path d="M66 84 C64 48 172 42 175 84" fill="none" stroke="#45c4bb" strokeWidth="3.5" strokeLinecap="round" />
      <rect x="54" y="72" width="20" height="30" rx="9" fill="#2a9d96" stroke="#155e5a" strokeWidth="3" />
      <rect x="168" y="72" width="20" height="30" rx="9" fill="#2a9d96" stroke="#155e5a" strokeWidth="3" />
      <path d="M176 100 C174 120 160 132 146 136" fill="none" stroke="#155e5a" strokeWidth="4" strokeLinecap="round" />
      <circle cx="144" cy="136" r="5" fill="#155e5a" />

      {/* the face, peeking out of the costume */}
      <g transform="translate(-2 -14)">
        <ellipse cx="120" cy="140" rx="50" ry="42" fill="#f6c21c" stroke="#d99b00" strokeWidth="3" />
        <ellipse cx="120" cy="141" rx="45" ry="37" fill="url(#mascot-fur)" stroke={INK} strokeWidth="2.5" />
        {/* tabby stripes */}
        <g stroke="#7a726a" strokeWidth="3.2" strokeLinecap="round">
          <path d="M108 108 L111 119" />
          <path d="M120 105 L120 118" />
          <path d="M132 108 L129 119" />
          <path d="M80 132 L91 135" />
          <path d="M80 142 L91 142" />
          <path d="M160 132 L149 135" />
          <path d="M160 142 L149 142" />
        </g>
        <ellipse cx="120" cy="157" rx="25" ry="16" fill="#efebe6" />
        {/* eyes */}
        <g className="mascot-blink">
          <ellipse cx="102" cy="139" rx="10" ry="11" fill="#2a1a10" />
          <ellipse cx="138" cy="139" rx="10" ry="11" fill="#2a1a10" />
          <ellipse cx="102" cy="141" rx="7" ry="8" fill="#7a4a24" />
          <ellipse cx="138" cy="141" rx="7" ry="8" fill="#7a4a24" />
          <circle cx="98.5" cy="134.5" r="3.6" fill="#fff" />
          <circle cx="134.5" cy="134.5" r="3.6" fill="#fff" />
          <circle cx="105" cy="144" r="1.6" fill="#fff" />
          <circle cx="141" cy="144" r="1.6" fill="#fff" />
        </g>
        {/* blush, nose, smile, whiskers */}
        <ellipse cx="88" cy="156" rx="7" ry="4" fill="#f59ab0" opacity="0.6" />
        <ellipse cx="152" cy="156" rx="7" ry="4" fill="#f59ab0" opacity="0.6" />
        <path d="M115 152 Q120 150 125 152 Q122.5 157 120 158 Q117.5 157 115 152 Z" fill="#f08aa4" stroke={INK} strokeWidth="1.2" />
        <path d="M120 158 Q117 164 112 161 M120 158 Q123 164 128 161" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        <g stroke="#6b625a" strokeWidth="1.4" strokeLinecap="round">
          <path d="M90 156 L68 152" />
          <path d="M90 160 L69 163" />
          <path d="M150 156 L172 152" />
          <path d="M150 160 L171 163" />
        </g>
      </g>

      {/* the tablet's light on the chest */}
      <ellipse cx="104" cy="170" rx="38" ry="16" fill="url(#mascot-glow)" />

      {/* tablet, held tilted in front of the chest */}
      <g transform="rotate(22 90 182)">
        <rect x="58" y="161" width="64" height="44" rx="6" fill="#dbe6f0" stroke="#55677a" strokeWidth="3" />
        <rect x="63" y="166" width="54" height="34" rx="3.5" fill="url(#mascot-screen)" />
        <path d="M70 172 L84 172 M70 178 L96 178" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" opacity="0.8" />
      </g>
      <path className="mascot-twinkle" d={star(114, 168, 8)} fill="#8b6cff" stroke="#3b2a8a" strokeWidth="1.5" style={{ animationDelay: '0.3s' }} />

      {/* paws on the tablet: a round one at its corner, a striped arm along its side */}
      <g stroke={INK} strokeWidth="2.5">
        <ellipse cx="64" cy="186" rx="10" ry="9" fill="url(#mascot-fur)" />
        <path d="M126 164 C140 164 146 176 142 188 C138 198 126 198 122 190" fill="url(#mascot-fur)" strokeLinejoin="round" />
      </g>
      <g stroke="#7a726a" strokeWidth="2.4" strokeLinecap="round">
        <path d="M133 170 L136 180" />
        <path d="M126 173 L129 183" />
      </g>

      {/* feet, pink beans up */}
      {[
        [78, 208],
        [134, 210],
      ].map(([x, y]) => (
        <g key={x}>
          <ellipse cx={x} cy={y} rx="15" ry="11" fill="url(#mascot-fur)" stroke={INK} strokeWidth="2.5" />
          <ellipse cx={x} cy={y + 2} rx="5.5" ry="4" fill="#f59ab0" />
          <circle cx={x - 7} cy={y - 4} r="2.4" fill="#f59ab0" />
          <circle cx={x} cy={y - 6} r="2.4" fill="#f59ab0" />
          <circle cx={x + 7} cy={y - 4} r="2.4" fill="#f59ab0" />
        </g>
      ))}
    </svg>
  );
}
