"use client";

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useCookiePreferences, writeConsent } from "@/lib/cookie-consent";

export default function VideoEmbed({
  title,
  embedUrl,
}: {
  title: string;
  embedUrl: string;
}) {
  const preferences = useCookiePreferences();
  // Caricato in questa visita con un clic (parte in riproduzione) oppure già consentito.
  const [requested, setRequested] = useState(false);
  const loaded = requested || preferences.video === "granted";

  if (loaded) {
    return (
      <iframe
        src={requested ? `${embedUrl}?autoplay=1` : embedUrl}
        title={title}
        className="absolute inset-0 h-full w-full border-0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
      />
    );
  }

  if (preferences.video === "denied") {
    return (
      <div className="video-launch video-launch-declined">
        <span>VIDEO YOUTUBE NON CARICATO</span>
        <span>
          <button type="button" className="text-link" onClick={() => setRequested(true)}>
            Carica solo questa volta
          </button>
          <a className="text-link" href="/cookie#preferenze">
            Preferenze cookie
          </a>
        </span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        writeConsent("video", "granted");
        setRequested(true);
      }}
      className="video-launch"
      aria-label={`Riproduci ${title}`}
    >
      <span>ARCHIVIO VIDEO / UNDER THE TOWER</span>
      <span>
        Riproduci <ArrowUpRight size={30} />
      </span>
    </button>
  );
}
