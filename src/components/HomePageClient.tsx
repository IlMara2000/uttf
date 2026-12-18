"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { isOptimizableImage, resolvePublicationUrl } from '@/lib/storage-media';
import Link from "next/link";
import Image from "next/image";
import { ArrowDown, ArrowUpRight, X } from "lucide-react";
import VisitSection from "@/components/VisitSection";
import { labCategories } from "@/app/labs/lab-data";
import FactoryScene from "@/components/FactoryScene";
import FactoryTicker from "@/components/FactoryTicker";
import { Dialog } from "radix-ui";
import type { HomePhoto } from "@/lib/home-photo";
import {
  publicSections,
  sectionNumber,
  type PublicSectionId,
  type SectionKicker as PublicSectionKicker,
} from "@/lib/public-sections";

type Publication = {
  id: string | number;
  created_at: string;
  title: string;
  description: string | null;
  image_url: string;
};
const fallback: Publication[] = [
  {
    id: "factory-update",
    created_at: "",
    title: "RAP F*CKTORY al Barrio’s Live.",
    description:
      "Scrittura, prove e due barre: il laboratorio rap della Factory è passato dal Barrio’s Live di Milano.",
    image_url: "/instagram/post2.jpeg",
  },
];
const activities = labCategories.map((lab) => ({
  slug: lab.slug,
  title: lab.title,
  label: lab.tags[0],
  text: lab.description,
}));

const participateActions = [
  {
    href: "/labs",
    title: "Partecipa a un lab",
    text: "Rap, scrittura, graffiti e incontri: scegli l’attività e compila il modulo.",
    cta: "Guarda i laboratori",
  },
  {
    href: "/team#collabora",
    title: "Dai una mano",
    text: "Serve aiuto in laboratorio, agli eventi e dietro le quinte. Porta quello che sai fare.",
    cta: "Collabora con noi",
  },
  {
    href: "mailto:ass.uttf@gmail.com",
    title: "Costruiamo qualcosa",
    text: "Hai uno spazio, un progetto o un’idea da far girare con noi? Scrivici.",
    cta: "Scrivi all’associazione",
  },
];

type HomeSection = {
  id: PublicSectionId;
  /** Le sezioni senza kicker restano fuori dalla numerazione. */
  kicker?: PublicSectionKicker;
  content: (kicker: ReactNode) => ReactNode;
};

function SectionKicker({ number, title, subtitle, className }: PublicSectionKicker & { number: string }) {
  return (
    <div className={className ? `section-kicker ${className}` : "section-kicker"}>
      <span>
        {number} / {title}
      </span>
      <span>{subtitle}</span>
    </div>
  );
}

/**
 * Il numero di ogni kicker viene dalla posizione della sezione in
 * `lib/public-sections`, non da un testo scritto a mano: spostare una sezione
 * (o togliere una voce senza kicker dalla conta) aggiorna i numeri.
 */
function renderSections(sections: HomeSection[]) {
  return sections.map((section) => {
    const number = section.kicker ? sectionNumber(section.id) : null;
    if (!section.kicker || !number) {
      return <Fragment key={section.id}>{section.content(null)}</Fragment>;
    }
    return (
      <Fragment key={section.id}>
        {section.content(
          <SectionKicker
            number={number}
            title={section.kicker.title}
            subtitle={section.kicker.subtitle}
            className={section.kicker.className}
          />,
        )}
      </Fragment>
    );
  });
}

export default function HomePageClient({
  initialPhoto,
}: {
  initialPhoto: HomePhoto;
}) {
  const [publications, setPublications] = useState<Publication[]>([]);
  const [selected, setSelected] = useState<Publication | null>(null);
  const newsRef = useRef<HTMLElement>(null);
  const lastTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    )
      return;
    let active = true;
    async function fetchPublications() {
      try {
        const { supabase } = await import("@/lib/supabase");
        const { data, error } = await supabase
          .from("publications")
          .select("id, created_at, title, description, image_url")
          .order("created_at", { ascending: false })
          .limit(6);
        // Il vecchio post "Work in progress" è un segnaposto: finché resta
        // pubblicato, il diario mostra il contenuto reale di riserva.
        const visible = (data ?? []).filter((post) => {
          const text = `${post.title} ${post.description ?? ""}`.toLowerCase();
          return !text.includes("work in progress") && !text.includes("presto aggiorneremo");
        });
        if (active && !error && visible.length)
          setPublications(visible.map((post) => ({ ...post, image_url: resolvePublicationUrl(post.image_url) })) as Publication[]);
      } catch {
        /* Keep the editorial fallback when publications are unavailable. */
      }
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          observer.disconnect();
          void fetchPublications();
        }
      },
      { rootMargin: "500px" },
    );
    if (newsRef.current) observer.observe(newsRef.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, []);
  const mediaUrl = (url: string) =>
    url.startsWith("http") || url.startsWith("/")
      ? url
      : `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/publications/${url}`;
  const isVideo = (url: string) => /\.(mp4|webm|ogg|mov)(?:\?|$)/i.test(url);

  const sectionContent: Record<PublicSectionId, (kicker: ReactNode) => ReactNode> = {
    mappa: (kicker) => <VisitSection kicker={kicker} />,
    diario: (kicker) => (
      <section ref={newsRef} className="news-section content-width">
        {kicker}
        <div className="section-heading">
          <h2>
            Succede sotto
            <br />
            la torre.
          </h2>
          <Link href="/feed" className="text-link">
            Tutto il diario <ArrowUpRight size={18} />
          </Link>
        </div>
        <div className="news-grid">
          {(publications.length ? publications : fallback).map((post) => (
            <button
              key={post.id}
              className="news-card"
              onClick={(event) => {
                lastTrigger.current = event.currentTarget;
                setSelected({ ...post, image_url: mediaUrl(post.image_url) });
              }}
            >
              <div className="news-photo">
                {isVideo(post.image_url) ? (
                  <video
                    src={mediaUrl(post.image_url)}
                    preload="metadata"
                    muted
                    playsInline
                    aria-label={post.title}
                  />
                ) : (
                  <Image
                    src={mediaUrl(post.image_url)}
                    alt={post.title}
                    fill
                    sizes="(min-width: 900px) 33vw, 100vw"
                    unoptimized={!isOptimizableImage(post.image_url)}
                  />
                )}
              </div>
              <div className="news-copy">
                <span className="eyebrow">
                  {post.created_at
                    ? new Date(post.created_at).toLocaleDateString("it-IT")
                    : "Dalla Factory"}
                </span>
                <h3>
                  {post.title} <ArrowUpRight size={22} />
                </h3>
                <p>{post.description}</p>
                <span className="text-link">Leggi l’aggiornamento</span>
              </div>
            </button>
          ))}
          {!publications.length && (
            <Link href="/feed" className="diary-invite">
              <span className="eyebrow">Ci trovi anche qui</span>
              <h3>
                La Factory.
                <br />
                Senza
                <br />
                bella copia.
              </h3>
              <p>
                Foto, video e aggiornamenti da laboratori, eventi e sede.
              </p>
              <span className="card-bottom">
                Apri il diario <ArrowUpRight size={24} />
              </span>
            </Link>
          )}
        </div>
      </section>
    ),
    associazione: (kicker) => (
      <section id="associazione" className="mission-section">
        <div className="content-width">
          {kicker}
          <div className="mission-grid">
            <h2>
              Nessuno da
              <br />
              rimettere
              <br />
              <span>in riga.</span>
            </h2>
            <div>
              <p>
                Non mettiamo etichette. Ascoltiamo quello che hanno da dire i
                ragazzi. Rap, scrittura e cultura urbana servono a tirarlo
                fuori.
              </p>
              <p>
                Dietro c’è un gruppo di artisti, tecnici e volontari. Chi sa
                fare mostra agli altri, chi arriva per la prima volta trova
                qualcuno che lo mette in gioco.
              </p>
              <Link href="/team" className="text-link">
                Conosci il team <ArrowUpRight size={18} />
              </Link>
            </div>
          </div>
        </div>
      </section>
    ),
    comunita: () => (
      <section className="community-section content-width">
        <div className="community-photo">
          <Image
            src="/labs/foto3.jpeg"
            alt="Un momento di confronto durante un laboratorio rap della Factory"
            fill
            sizes="(min-width: 900px) 50vw, 100vw"
          />
        </div>
        <div className="community-copy">
          <span className="eyebrow">Il rispetto non si abbassa.</span>
          <h2>
            Alza la voce.
            <br />
            Poi ascolta.
          </h2>
          <p>
            Il microfono passa di mano: chi ascolta poi sale a dire la sua. Da
            un foglio di quaderno a una strofa pronta, insieme.
          </p>
          <Link href="/galleria" className="clay-button light">
            Guarda la galleria <ArrowUpRight size={18} />
          </Link>
          <Link href="/stream" className="text-link">
            Video e live <ArrowUpRight size={17} />
          </Link>
        </div>
      </section>
    ),
    passaporto: (kicker) => (
      <section id="passaporto" className="passport-promo content-width">
        {kicker}
        <div className="passport-promo-card">
          <div>
            <span className="eyebrow">Passaporto digitale UTTF</span>
            <h2>
              Un solo QR.
              <br />
              <span>I tuoi timbri.</span>
            </h2>
            <p>
              Crea il passaporto una volta sola. Mostralo alle imprese che partecipano agli
              eventi, raccogli i timbri e portali con te. Si installa sul telefono come un&apos;app.
            </p>
          </div>
          <div className="passport-promo-actions">
            <Link href="/passaporto" className="clay-button">
              Crea il tuo passaporto <ArrowUpRight size={18} />
            </Link>
            <span>Il QR è sempre lo stesso: non devi rifarlo a ogni evento.</span>
          </div>
        </div>
      </section>
    ),
    partecipa: (kicker) => (
      <section id="partecipa" className="participate-section">
        <div className="content-width">
          {kicker}
          <div className="participate-heading">
            <h2>
              Porta quello
              <br />
              che <span>sei.</span>
            </h2>
            <p>
              Il personaggio lascialo a casa.
              <br />
              Scegli il modo che ti somiglia.
            </p>
          </div>
          <div className="participate-grid">
            {participateActions.map((action, index) => {
              const content = (
                <>
                  <span className="participate-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3>{action.title}</h3>
                  <p>{action.text}</p>
                  <span>
                    {action.cta} <ArrowUpRight size={19} />
                  </span>
                </>
              );
              return action.href.startsWith("mailto:") ? (
                <a key={action.href} href={action.href}>
                  {content}
                </a>
              ) : (
                <Link key={action.href} href={action.href}>
                  {content}
                </Link>
              );
            })}
          </div>
        </div>
      </section>
    ),
    laboratori: (kicker) => (
      <section className="activities-section content-width">
        {kicker}
        <div className="section-heading">
          <h2>
            Meno prediche.
            <br />
            Più pratica.
          </h2>
          <Link href="/labs" className="text-link">
            Tutti i laboratori <ArrowUpRight size={18} />
          </Link>
        </div>
        <div className="activity-grid">
          {activities.map((activity, index) => (
            <Link
              href={`/labs/${activity.slug}`}
              className="activity-card"
              key={activity.slug}
            >
              <div className="activity-top">
                <span className="card-index">
                  {String(index + 1).padStart(2, "0")}
                </span>
              </div>
              <span className="eyebrow">{activity.label}</span>
              <h3>{activity.title}</h3>
              <p>{activity.text}</p>
              <span className="card-bottom">
                Scopri di più <ArrowUpRight size={20} />
              </span>
            </Link>
          ))}
        </div>
      </section>
    ),
  };

  // Ordine delle sezioni e testi dei kicker vivono in lib/public-sections:
  // qui resta solo il contenuto, indicizzato per id.
  const sections: HomeSection[] = publicSections.map(({ id, kicker }) => ({
    id,
    kicker,
    content: sectionContent[id],
  }));

  return (
    <main className="home-page">
      <div className="hero-stage">
        <section className="home-hero content-width">
          <div className="hero-copy">
            <span className="eyebrow">
              Rozzano / Cultura urbana / Impegno sociale
            </span>
            <h1 aria-label="Non stare al tuo posto.">
              <span className="hero-line">Non stare</span>
              <span className="hero-line">al tuo</span>
              <span className="hero-line hero-line-accent">posto.</span>
            </h1>
            <p>
              Under The Tower Factory nasce a Rozzano. Facciamo laboratori di
              rap e scrittura, incontri e iniziative di strada. Non serve saper
              fare: serve voglia di provarci.
            </p>
            <div className="hero-actions">
              <Link href="/labs" className="clay-button">
                Scopri i laboratori <ArrowUpRight size={19} />
              </Link>
              <a href="#associazione" className="text-link">
                La nostra storia <ArrowDown size={17} />
              </a>
            </div>
          </div>
          <FactoryScene initialPhoto={initialPhoto} />
        </section>
      </div>
      <FactoryTicker />
      {renderSections(sections)}
      <Dialog.Root
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="editorial-modal-overlay" />
          <Dialog.Content
            className="editorial-modal"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              lastTrigger.current?.focus();
            }}
          >
            {selected && (
              <>
                <Dialog.Close
                  className="modal-close"
                  aria-label="Chiudi aggiornamento"
                >
                  <X size={22} />
                </Dialog.Close>
                <div className="modal-media">
                  {isVideo(selected.image_url) ? (
                    <video
                      src={selected.image_url}
                      controls
                      autoPlay
                      playsInline
                    />
                  ) : (
                    <Image
                      src={selected.image_url}
                      alt={selected.title}
                      width={1000}
                      height={1000}
                      unoptimized={!isOptimizableImage(selected.image_url)}
                    />
                  )}
                </div>
                <div className="modal-copy">
                  <Dialog.Title>{selected.title}</Dialog.Title>
                  <Dialog.Description>
                    {selected.description ||
                      "Un aggiornamento dalla Factory."}
                  </Dialog.Description>
                  {selected.created_at && (
                    <time dateTime={selected.created_at}>
                      {new Date(selected.created_at).toLocaleDateString(
                        "it-IT",
                      )}
                    </time>
                  )}
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}
