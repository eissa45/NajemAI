import type { Config } from 'tailwindcss';

/**
 * Najem AI brand identity: Royal Purple, Deep Purple, Champagne Gold, Ivory and Deep Plum.
 * The canvas is a plum night; violet carries depth and glow; champagne gold is the accent for
 * actions and the brand mark; ivory is the text. Light tones are lifted where small text needs
 * contrast on the night canvas (≥ 7:1 for ink and mist, ≥ 4.5:1 for accent).
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        // Montserrat sets Latin and digits; Arabic falls through to Readex Pro.
        sans: ['var(--font-montserrat)', 'var(--font-readex)', 'system-ui', 'sans-serif'],
        // Playfair Display for the Latin wordmark and display figures.
        display: ['var(--font-playfair)', 'var(--font-readex)', 'serif'],
      },
      colors: {
        night: '#12071F',
        abyss: '#1A0B2E',
        ink: '#F7F3EA',
        mist: '#B7A9CF',
        gold: '#D9BC86',
        iris: '#B49AF0',
        glass: 'rgb(255 255 255 / 0.045)',
        accent: {
          DEFAULT: '#C8A56A',
          hover: '#D6B77F',
          press: '#B8945A',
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
          finance: '#E0C48E',
          legal: '#C4A6FF',
          operations: '#8FB8FF',
          marketing: '#F29CC4',
          real_estate: '#7ED6C0',
        },
      },
      boxShadow: {
        raised: 'inset 0 1px 0 rgb(255 255 255 / 0.07), 0 0 0 1px rgb(200 170 255 / 0.09), 0 18px 40px -18px rgb(0 0 0 / 0.8)',
        'raised-sm': 'inset 0 1px 0 rgb(255 255 255 / 0.06), 0 0 0 1px rgb(200 170 255 / 0.08), 0 8px 20px -12px rgb(0 0 0 / 0.65)',
        well: 'inset 0 2px 6px rgb(0 0 0 / 0.55), inset 0 0 0 1px rgb(200 170 255 / 0.07)',
        glow: '0 0 0 1px rgb(200 165 106 / 0.55), 0 0 28px -6px rgb(200 165 106 / 0.65)',
        violet: '0 0 0 1px rgb(106 46 187 / 0.6), 0 0 32px -8px rgb(106 46 187 / 0.8)',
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
