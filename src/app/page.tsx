import "./public-site.css";
import { Suspense } from "react";
import HomePageClient from "@/components/HomePageClient";
import { loadHomePhoto } from "@/lib/home-photo";

// La foto cambia raramente: la pagina resta statica e si rigenera ogni minuto.
export const revalidate = 60;

async function HomeContent() {
  const initialPhoto = await loadHomePhoto();
  return <HomePageClient initialPhoto={initialPhoto} />;
}

export default function HomePage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh" }} aria-hidden="true" />}>
      <HomeContent />
    </Suspense>
  );
}
