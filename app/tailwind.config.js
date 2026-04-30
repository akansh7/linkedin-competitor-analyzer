/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  safelist: [
    { pattern: /bg-brand-/ },
    { pattern: /text-brand-/ },
    { pattern: /border-brand-/ },
    'bg-pampas', 'text-ink', 'text-cloudy', 'border-pampas',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans:  ['DM Sans', 'system-ui', 'sans-serif'],
        serif: ['Lora', 'Georgia', 'serif'],
      },
      colors: {
        brand: {
          50:  '#fdf3ee',
          100: '#fae3d4',
          200: '#f5c4a4',
          400: '#d07550',
          500: '#c15f3c',
          600: '#a8512f',
          700: '#8f4428',
        },
        pampas: '#f4f3ee',
        cloudy: '#b1ada1',
        ink:    '#1a1a18',
      },
    },
  },
  plugins: [],
};
