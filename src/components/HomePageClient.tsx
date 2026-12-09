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
    title: "La Factory si muove.",
    description:
      "Stiamo preparando i prossimi appuntamenti. Qui trovi le novità e le storie della nostra comunità.",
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
    text: "Scopri un linguaggio, coltiva una passione, mettiti in gioco.",
    cta: "Vai al modulo di iscrizione",
  },
  {
    href: "/team#collabora",
    title: "Dai una mano",
    text: "Metti tempo, idee e competenze al servizio della comunità.",
    cta: "Collabora con noi",
  },
  {
    href: "mailto:ass.uttf@gmail.com",
    title: "Costruiamo qualcosa",
    text: "Sei una realtà del territorio? Parliamo del tuo progetto.",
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
        if (active && !error && data?.length)
          setPublications(data.map((post) => ({ ...post, image_url: resolvePublicationUrl(post.image_url) })) as Publication[]);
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
                Foto, racconti e voci da dentro la Factory. Segui quello che
                stiamo costruendo.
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
                Non ci interessa mettere un’etichetta ai ragazzi. Ci interessa
                quello che hanno da dire. Rap, musica e cultura urbana sono
                gli strumenti: per esprimersi, incontrarsi e crescere.
              </p>
              <p>
                Artisti, volontari e partecipanti condividono esperienze e
                competenze. Un laboratorio, un incontro, un progetto alla volta:
                così costruiamo la nostra comunità.
              </p>
              <Link href="/team" className="text-link">
                Conosci le persone della Factory <ArrowUpRight size={18} />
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
            Un microfono che passa di mano. Un’idea che prende forma. Un gruppo
            che ti ascolta. La Factory vive in questi momenti.
          </p>
          <Link href="/galleria" className="clay-button light">
            Guarda cosa nasce qui <ArrowUpRight size={18} />
          </Link>
          <Link href="/stream" className="text-link">
            Video e live dalla Factory <ArrowUpRight size={17} />
          </Link>
        </div>
      </section>
    ),
    passaporto: (kicker) => (
      <section id="passaporto" className="passport-promo content-width">
        {kicker}
        <div className="passport-promo-card">
          <div>
            <span className="eyebrow">La tua tessera della community</span>
            <h2>
              Un solo QR.
              <br />
              <span>Tutti gli eventi.</span>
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
            <span>Il QR è permanente. La Factory cresce, il passaporto resta.</span>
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
              Il personaggio puoi lasciarlo a casa.
              <br />
              C’è più di un modo per entrare nella Factory.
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
              Siamo Under The Tower Factory, a Rozzano. Mettiamo al centro i
              ragazzi, le loro idee e la forza di fare comunità attraverso
              l’arte.
            </p>
            <div className="hero-actions">
              <Link href="/labs" className="clay-button">
                Scopri i laboratori <ArrowUpRight size={19} />
              </Link>
              <a href="#associazione" className="text-link">
                La nostra storia <ArrowDown size={17} />
              </a>
            </div>
            <div className="hero-footnote">
              <span>LE ETICHETTE, FUORI.</span>
              <span>LE PERSONE, DENTRO.</span>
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
                      "Un aggiornamento dalla comunità Under The Tower Factory."}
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
