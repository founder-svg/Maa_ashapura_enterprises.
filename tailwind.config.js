/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          blue: '#061A48',     // Deep Royal Temple Navy (from Maa Ashapura logo)
          navy: '#061A48',
          navyDark: '#030E2B',
          gold: '#F59E0B',     // Sacred Saffron Gold
          saffron: '#FB923C',  // Radiant Orange Flame
          orange: '#EA580C',   // Energetic LPG Flame
          red: '#DC2626',      // Sindoor Crimson Red
          crimson: '#D91E2A',
          ivory: '#FFFDF8',    // Warm Sacred Silk Background
          cyan: '#0284C7',
          dark: '#06122E',
          surface: '#FDF9F0',
          card: '#FFFFFF',
          border: '#FDE68A'
        }
      }
    },
  },
  plugins: [],
}
