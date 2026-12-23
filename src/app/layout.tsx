import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "./globals.css";

const garamond = localFont({
  src: [
    { path: "../fonts/eb-garamond-latin-wght-normal.woff2", weight: "400 800", style: "normal" },
    { path: "../fonts/eb-garamond-latin-wght-italic.woff2", weight: "400 800", style: "italic" },
  ],
  variable: "--font-garamond",
  adjustFontFallback: false,
});
const garamondExtended = localFont({
  src: [
    { path: "../fonts/eb-garamond-latin-ext-wght-normal.woff2", weight: "400 800", style: "normal" },
    { path: "../fonts/eb-garamond-latin-ext-wght-italic.woff2", weight: "400 800", style: "italic" },
  ],
  variable: "--font-garamond-extended",
  preload: false,
  adjustFontFallback: false,
});
const figtree = localFont({
  src: "../fonts/figtree-latin-wght-normal.woff2",
  weight: "300 900",
  variable: "--font-figtree",
  adjustFontFallback: false,
});
const figtreeExtended = localFont({
  src: "../fonts/figtree-latin-ext-wght-normal.woff2",
  weight: "300 900",
  variable: "--font-figtree-extended",
  preload: false,
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "Synth",
  description: "Drop any link. Listen to it like a podcast.",
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Synth", statusBarStyle: "black-translucent" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0b0b09", colorScheme: "dark", viewportFit: "cover" };

export default function Layout({ children }: { children: ReactNode }) {
  const fonts = [garamond, garamondExtended, figtree, figtreeExtended].map((font) => font.variable).join(" ");
  return (
    <html lang="en" className={fonts}>
      <body>{children}</body>
    </html>
  );
}
