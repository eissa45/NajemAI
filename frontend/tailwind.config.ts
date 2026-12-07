import type { Config } from 'tailwindcss';

/**
 * Najem, dark edition. Brand navy, cyan and gold from the official lockup
 * (public/assets/branding/najem-logo.png) on a night canvas.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-readex)', 'system-ui', 'sans-serif'],
      },
      colors: {
        night: '#060D1E',
        abyss: '#0B1733',
        ink: '#E6EDF8',
        mist: '#8C9BBA',
        // Brand gold lifted for small text on the dark canvas (contrast ≥ 7:1 on night).
        gold: '#D4B26A',
        // Soft violet accent for the operations company and secondary glow.
        iris: '#9AA8FF',
        glass: 'rgb(255 255 255 / 0.045)',
        najem: {
          navy: '#122953',
          cyan: '#15BEDD',
          gold: '#AD8732',
        },
      },
      boxShadow: {
        // Raised glass: top highlight, hairline edge, soft drop into the night.
        raised: 'inset 0 1px 0 rgb(255 255 255 / 0.07), 0 0 0 1px rgb(255 255 255 / 0.08), 0 18px 40px -18px rgb(0 0 0 / 0.75)',
        'raised-sm': 'inset 0 1px 0 rgb(255 255 255 / 0.06), 0 0 0 1px rgb(255 255 255 / 0.07), 0 8px 20px -12px rgb(0 0 0 / 0.6)',
        // Recessed well for inputs and pressed controls.
        well: 'inset 0 2px 6px rgb(0 0 0 / 0.5), inset 0 0 0 1px rgb(255 255 255 / 0.06)',
        glow: '0 0 0 1px rgb(21 190 221 / 0.5), 0 0 28px -6px rgb(21 190 221 / 0.7)',
      },
      borderRadius: {
        panel: '28px',
      },
      keyframes: {
        draw: { from: { strokeDashoffset: '1' }, to: { strokeDashoffset: '0' } },
        appear: { from: { opacity: '0' }, to: { opacity: '1' } },
      },
      animation: {
        draw: 'draw 2.4s cubic-bezier(0.22, 1, 0.36, 1) both',
        appear: 'appear 1.2s ease-out both',
      },
    },
  },
  plugins: [],
};

export default config;
