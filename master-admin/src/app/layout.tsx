import type { Metadata } from "next";
import localFont from "next/font/local";
import "./style.css";

const manrope = localFont({
  src: "./fonts/Manrope-Variable.ttf",
  variable: "--font-manrope",
  weight: "200 800",
  display: "swap",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "Npay | Master admin",
  icons: { icon: "/branding/npay-agent-app-icon.svg", apple: "/branding/apple-touch-icon.png" },
  robots: { index: false, follow: false },
  description: "Npay administrator sign-in and agent management",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={manrope.variable}>
      <body>{children}</body>
    </html>
  );
}
