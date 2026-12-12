const { fontFamily } = require("tailwindcss/defaultTheme");

module.exports = {
  mode: "jit",
  content: ["./index.html", "./src/**/*.{vue,js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter var", ...fontFamily.sans],
      },
      fontSize: {
        eyebrow: ["11px", { lineHeight: "16px", letterSpacing: "0.08em" }],
        annotation: ["8px", { lineHeight: "10px", letterSpacing: "0.075em" }],
      },
      borderRadius: {
        card: "16px",
        button: "12px",
        input: "10px",
      },
      boxShadow: {
        card: "0 4px 20px rgba(0,0,0,0.25)",
        hover: "0 6px 30px rgba(0,0,0,0.35)",
        float: "0 10px 40px rgba(0,0,0,0.45)",
      },
      colors: {
        surface: {
          page: "#0B0C0E",
          card: "#121417",
          elevated: "#171A1F",
        },
        text: {
          primary: "#E6E8EB",
          secondary: "#A1A6AD",
          muted: "#6B7078",
        },
        accent: {
          DEFAULT: "#2BD97F",
          hover: "#25C46F",
          subtle: "rgba(43,217,127,0.12)",
          fill: "rgba(43,217,127,0.10)",
          faint: "rgba(43,217,127,0.04)",
          vault: "rgba(43,217,127,0.35)",
        },
        blueprint: {
          line: "#A1A6AD",
          planned: "#6B7078",
        },
        status: {
          success: "#2BD97F",
          error: "#FF5C5C",
          warning: "#FFB020",
        },
        border: {
          DEFAULT: "rgba(255,255,255,0.08)",
          subtle: "rgba(255,255,255,0.04)",
        },
      },
      backgroundImage: {
        "blueprint-grid":
          "linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)",
      },
      aspectRatio: {
        plan: "342 / 240",
      },
      backgroundSize: {
        grid: "24px 24px",
      },
      keyframes: {
        "light-up": {
          "0%": { opacity: "0.15" },
          "100%": { opacity: "1" },
        },
      },
      animation: {
        "light-up": "light-up 700ms ease-out both",
      },
      spacing: {
        "form-field": "16px",
        section: "32px",
      },
    },
  },
};
