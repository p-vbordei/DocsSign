/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./web/**/*.{js,ts,jsx,tsx}",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        docusign: {
          navy: '#002B49',
          'navy-dark': '#001D33',
          'navy-light': '#0A3B60',
          blue: '#005CB9',
          'blue-hover': '#004A94',
          yellow: '#FFC820',
          'yellow-hover': '#EAB308',
          gold: '#E5B20D',
          bg: '#F4F5F7',
          border: '#D1D5DB',
        },
      },
      fontFamily: {
        signature: ['Caveat', 'Great Vibes', 'cursive', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
