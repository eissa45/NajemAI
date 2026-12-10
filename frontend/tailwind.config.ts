import type { Config } from 'tailwindcss';

/**
 * Najem AI brand identity: Royal Purple, Deep Purple, Champagne Gold, Ivory and Deep Plum.
 * The canvas is a plum night; violet carries depth and glow; champagne gold is the accent for
 * actions and the brand mark; ivory is the text. Light tones are lifted where small text needs
 * contrast on the night canvas (≥ 7:1 for ink and mist, ≥ 4.5:1 for accent).
 */
/** A theme colour: its channels come from globals.css, so light and dark share one class name. */
const v = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        // --font-ui puts IBM Plex Sans Arabic first on Arabic pages and Montserrat first on English ones (globals.css).
        sans: ['var(--font-ui)', 'system-ui', 'sans-serif'],
        // Playfair Display for the Latin wordmark and display figures; Arabic falls through.
        display: ['var(--font-playfair)', 'var(--font-arabic)', 'serif'],
      },
      colors: {
        night: v('night'),
        abyss: v('abyss'),
        ink: v('ink'),
        mist: v('mist'),
        gold: v('gold'),
        iris: v('iris'),
        // Washes and hairlines: white on the dark theme, plum on the light one.
        tint: v('tint'),
        glass: 'var(--glass)',
        accent: {
          DEFAULT: v('accent'),
          hover: v('accent-hover'),
          press: v('accent-press'),
        },
        brand: {
          royal: '#3B0D6A',
          deep: '#6A2EBB',
          gold: '#C8A56A',
          ivory: '#F7F3EA',
          plum: '#1A0B2E',
        },
        // One colour per Najem company, tuned to sit together on the plum night.
        company: {
          finance: v('finance'),
          legal: v('legal'),
          operations: v('operations'),
          marketing: v('marketing'),
          real_estate: v('real-estate'),
        },
      },
      boxShadow: {
        raised: 'var(--shadow-raised)',
        'raised-sm': 'var(--shadow-raised-sm)',
        well: 'var(--shadow-well)',
        glow: 'var(--shadow-glow)',
        violet: 'var(--shadow-violet)',
      },
      borderRadius: {
        panel: '28px',
      },
      keyframes: {
        draw: { from: { strokeDashoffset: '1' }, to: { strokeDashoffset: '0' } },
        appear: { from: { opacity: '0' }, to: { opacity: '1' } },
        twinkle: { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0.35' } },
        breathe: { '0%, 100%': { transform: 'scale(1)', opacity: '0.9' }, '50%': { transform: 'scale(1.18)', opacity: '0.55' } },
        beacon: { '0%': { transform: 'scale(1)', opacity: '0.7' }, '100%': { transform: 'scale(2.6)', opacity: '0' } },
      },
      animation: {
        draw: 'draw 2.4s cubic-bezier(0.22, 1, 0.36, 1) both',
        appear: 'appear 1.2s ease-out both',
        twinkle: 'twinkle 3.2s ease-in-out infinite',
        breathe: 'breathe 4s ease-in-out infinite',
        beacon: 'beacon 2.2s cubic-bezier(0, 0, 0.2, 1) infinite',
      },
    },
  },
  plugins: [],
};

export default config;
