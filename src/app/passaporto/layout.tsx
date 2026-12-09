import type { Metadata, Viewport } from "next";
import "../passport.css";
import PwaRegister from "@/components/passport/PwaRegister";

export const metadata: Metadata = {
  title: { absolute: "Passaporto Digitale | UTTF" },
  description:
    "Il passaporto personale Under The Tower Factory: un QR permanente e i timbri di ogni evento.",
  applicationName: "Passaporto UTTF",
  manifest: "/passaporto/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Passaporto UTTF",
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

export default function PassportLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="passport-app">
      {children}
      <PwaRegister script="/passaporto/sw.js" scope="/passaporto/" />
    </div>
  );
}
