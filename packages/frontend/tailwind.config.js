/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    screens: { sm: "640px", md: "769px", lg: "1024px", xl: "1280px", "2xl": "1536px" },
    extend: {
      colors: {
        base: "#0B0F14",
        surface: "#151C26",
        primary: "#FF7849",
        emergency: "#EF4444",
        connected: "#22C55E",
      },
      fontFamily: {
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};
