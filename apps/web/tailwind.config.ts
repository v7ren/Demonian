/** @type {import('tailwindcss').Config} */
const config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ember: {
          400: "#e07848",
          500: "#c45c32",
          600: "#a44724",
        },
        ink: {
          950: "#12110f",
          900: "#1c1a17",
          800: "#2a2622",
          700: "#3d3832",
        },
      },
      fontFamily: {
        sans: ["Georgia", "ui-serif", "serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
