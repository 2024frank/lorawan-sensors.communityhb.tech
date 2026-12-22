import type { Metadata, Viewport } from "next";
import { Comfortaa, Figtree } from "next/font/google";
import "./globals.css";
const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"] });
const comfortaa = Comfortaa({ variable: "--font-comfortaa", subsets: ["latin"], weight: ["700"] });
export const metadata: Metadata = { title: { default: "Signal Mapper", template: "%s · Signal Mapper" }, description: "Walk with a LoRaWAN board and see how well your gateway hears it at every spot.", icons: { icon: "/favicon.svg" }, robots: { index: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ffffff" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body className={`${figtree.variable} ${comfortaa.variable} antialiased`}>{children}</body></html>;
}
