import { ArrowUpRight } from "lucide-react";
import VideoEmbed from "@/components/VideoEmbed";
import PublicPageIntro from "@/components/PublicPageIntro";
import { sectionMarker } from "@/lib/public-sections";

const stream = {
  title: "NO LIMIT JAM 2025",
  subtitle: "Archivio video UTTF",
  embedUrl: "https://www.youtube.com/embed/pnL4b4Xhaxg",
  watchUrl: "https://youtu.be/pnL4b4Xhaxg",
  status: "Archive online",
  viewers: "Replay",
  quality: "HD",
  latency: "0.0",
};

export default function StreamPage() {
  return (
    <main className="public-page">
      <PublicPageIntro
        number={sectionMarker("comunita")}
        eyebrow="Video e live"
        title={
          <>
            L’energia
            <br />
            resta <span>qui.</span>
          </>
        }
description="Video e replay dalla Factory. Per ora c’è il dopo video del NO LIMIT JAM 2025."
      />
      <div className="content-width">
        <section className="video-feature">
          <div className="video-feature-player">
            <VideoEmbed title={stream.title} embedUrl={stream.embedUrl} />
          </div>
          <div className="video-feature-caption">
            <div>
              <span className="eyebrow">Dall’archivio · Replay</span>
              <h2>{stream.title}</h2>
            </div>
            <a
              href={stream.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-link"
            >
              Guarda su YouTube <ArrowUpRight size={18} />
            </a>
          </div>
        </section>
        <section className="association-cta">
          <div>
            <span className="eyebrow">Sul canale YouTube</span>
            <h2>Il resto dei video è lì.</h2>
            <p>
              Video, live e progetti caricati sul canale della Factory.
            </p>
          </div>
          <a
            href="https://youtube.com/@underthetowerfactory83"
            target="_blank"
            rel="noopener noreferrer"
            className="clay-button light"
          >
            Apri YouTube <ArrowUpRight size={18} />
          </a>
        </section>
      </div>
    </main>
  );
}
