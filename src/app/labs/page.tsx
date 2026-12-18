import { Suspense } from "react";
import Image from "next/image";
import LabCards from "@/components/LabCards";
import { loadLabs } from "@/lib/labs-server";
import { ArrowUpRight } from "lucide-react";
import PublicPageIntro from "@/components/PublicPageIntro";
import { sectionMarker } from "@/lib/public-sections";

async function LabsContent() {
  const { labs, ready } = await loadLabs();
  return (
    <main className="public-page">
      <PublicPageIntro
        number={sectionMarker("laboratori")}
        eyebrow="I laboratori"
        title={
          <>
            Sbaglia pure.
            <br />
            Poi <span>riprova.</span>
          </>
        }
description="Laboratori di rap, scrittura e iniziative di strada. Si parte da zero o si porta quello che già sai: qui si scrive, si prova e si sbaglia senza fare scena."
      />
      <div className="content-width">
        <section
          className="photo-ribbon"
          aria-label="Momenti dai laboratori Under The Tower"
        >
          {[1, 2, 3, 4].map((i) => (
            <div key={i}>
              <Image
                src={`/labs/foto${i}.jpeg`}
                alt={`Persone e attività della Factory, foto ${i}`}
                fill
                preload={i === 1}
                sizes="(min-width: 800px) 25vw, 50vw"
              />
            </div>
          ))}
        </section>
        <LabCards initialLabs={labs} ready={ready} />
        <section id="iscrizioni" className="association-cta">
          <div>
            <span className="eyebrow">Info e iscrizioni</span>
            <h2>
              Non sai da dove
              <br />
              partire? Scrivici.
            </h2>
            <p>
              Ogni attività attiva ha il suo modulo. Se non sai quale scegliere, scrivici e ti diciamo dove iniziare.
            </p>
          </div>
          <a
            href="mailto:ass.uttf@gmail.com"
            className="clay-button light"
          >
            Chiedi informazioni <ArrowUpRight size={19} />
          </a>
        </section>
      </div>
    </main>
  );
}

export default function LabsPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh" }} aria-hidden="true" />}>
      <LabsContent />
    </Suspense>
  );
}
