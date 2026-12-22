/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        dental: {
          50:  '#f2fafa',
          100: '#d9f1f2',
          500: '#08a6a9',
          600: '#078f92',
          700: '#067477',
        },
        accent: '#feb518'
      }
    }
  },
  plugins: []
};
