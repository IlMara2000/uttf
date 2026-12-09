import type { Metadata, Viewport } from "next";
import "../passport.css";
import PwaRegister from "@/components/passport/PwaRegister";

export const metadata: Metadata = {
  title: { absolute: "Portale imprese | UTTF" },
  description: "Portale delle imprese autorizzate Under The Tower Factory: scanner QR e timbrature.",
  applicationName: "Imprese UTTF",
  manifest: "/impresa/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Imprese UTTF",
    statusBarStyle: "black-translucent",
  },
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function BusinessLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="business-app">
      {children}
      <PwaRegister script="/impresa/sw.js" scope="/impresa/" />
    </div>
  );
}
