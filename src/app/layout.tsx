import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const display = localFont({
  src: "./fonts/bricolage-latin.woff2",
  variable: "--font-bricolage",
  weight: "400 800",
  display: "swap",
});

const body = localFont({
  src: "./fonts/dm-sans-latin.woff2",
  variable: "--font-dm",
  weight: "400 700",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "ThirdShot — Pickleball tournaments, leagues and clubs",
    template: "%s · ThirdShot",
  },
  description:
    "Find pickleball tournaments and leagues, register in minutes, follow live brackets and standings, and run your club from one calm place.",
};

// Theme switch: the ThemePicker stores the choice in localStorage.paletteMode.
// /palettes.css is generated from globals.css on every dev start and build.
// Load it only when a palette is active, so other visitors do not download it.
const paletteSwitch = `(function(){try{var v=localStorage.getItem("paletteMode");if(v&&/^(ocean|clay|berry|gold|espresso)$/.test(v)){var c="palette-"+v;if(!document.documentElement.classList.contains(c)){document.documentElement.classList.add(c);var l=document.createElement("link");l.rel="stylesheet";l.href="/palettes.css";document.head.appendChild(l);}}}catch(e){}})();`;

// Shows a banner on every page when DEMO_DATA="true". Vercel bakes this in at build time.
const showDemoBanner = process.env.DEMO_DATA === "true";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${display.variable} ${body.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: paletteSwitch }} />
      </head>
      <body>
        {showDemoBanner ? (
          <div className="demo-banner" role="status">
            <strong>Demo data:</strong> the clubs, players, events and payments on this site are samples. Do not enter real personal or payment details.
          </div>
        ) : null}
        {children}
      </body>
    </html>
  );
}
