import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import RegistrationForm from "@/components/RegistrationForm";
import { notFound } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import PublicPageIntro from "@/components/PublicPageIntro";
import { sectionMarker } from "@/lib/public-sections";
import { loadLabs } from "@/lib/labs-server";

type LabDetailPageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({
  params,
}: LabDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const { labs } = await loadLabs();
  const lab = labs.find(lab => lab.slug === slug);

  if (!lab) {
    return {
      title: "Laboratorio non trovato | UTTF",
    };
  }

  return {
    title: `${lab.title} | UTTF Labs`,
    description: lab.description,
    alternates: {
      canonical: `/labs/${lab.slug}`,
    },
  };
}

async function LabDetailContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { labs, ready } = await loadLabs();
  const lab = labs.find(lab => lab.slug === slug);

  if (!lab) {
    notFound();
  }

  return (
    <main className="public-page">
      <PublicPageIntro
        number={sectionMarker("laboratori")}
        eyebrow="Laboratori e iniziative"
        title={lab.title}
        description={lab.description}
      >
        <Link href="/labs" className="text-link">
          Tutti i laboratori <ArrowUpRight size={17} />
        </Link>
      </PublicPageIntro>
      <div className="content-width lab-detail">
        <div>
          <h2>Info utili.</h2>
          <p>{lab.detailIntro}</p>
          <p>
            Per date e modalità di partecipazione, compila il modulo o scrivi
            all’associazione.
          </p>
          <a href="mailto:ass.uttf@gmail.com" className="text-link">
            Chiedici informazioni <ArrowUpRight size={17} />
          </a>
        </div>
        <aside>
          <span className="eyebrow">Di cosa si parla</span>
          <div className="tags">
            {lab.tags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
          <a
            href="#iscrizione"
            className="clay-button light"
          >
            Vai al modulo <ArrowUpRight size={17} />
          </a>
        </aside>
      </div>
      <div className="content-width" id="iscrizione"><RegistrationForm lab={lab} ready={ready}/></div>
    </main>
  );
}

export default function LabDetailPage({ params }: LabDetailPageProps) {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh" }} aria-hidden="true" />}>
      <LabDetailContent params={params} />
    </Suspense>
  );
}