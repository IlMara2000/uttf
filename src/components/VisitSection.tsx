'use client';

import Image from 'next/image';
import { useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import BookingPanel from '@/components/BookingPanel';
import WeeklyHours from '@/components/WeeklyHours';
import StaffBookingEditor from '@/components/StaffBookingEditor';
import { useCookiePreferences, writeConsent } from '@/lib/cookie-consent';

const destination = encodeURIComponent('Via dei Biancospini, 4, 20089 Rozzano MI, Italia');
const directions = `https://www.google.com/maps/dir/?api=1&destination=${destination}`;

function openDirections(event: MouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const agent = navigator.userAgent;
  if (/Android/i.test(agent)) {
    event.preventDefault();
    window.location.href = `geo:0,0?q=${destination}`;
  } else if (/iPhone|iPad|iPod|Macintosh/i.test(agent)) {
    event.preventDefault();
    window.location.href = `https://maps.apple.com/?daddr=${destination}`;
  }
}

export default function VisitSection({ kicker }: { kicker: ReactNode }) {
  const [bookingOpen, setBookingOpen] = useState(false);
  // La mappa di Google è un contenuto di terze parti: la carichiamo solo dopo un
  // clic esplicito, così nessun cookie di Google viene impostato in automatico.
  // La scelta resta sul dispositivo e si può revocare dalla pagina Cookie.
  const preferences = useCookiePreferences();
  const [manualLoad, setManualLoad] = useState(false);
  const mapLoaded = manualLoad || preferences.maps === 'granted';

  function loadMap() {
    writeConsent('maps', 'granted');
    setManualLoad(true);
  }

  return (
    <section className="visit-stage" aria-labelledby="visit-title">
      <Image src="/bg-uttf.jpg" alt="" fill sizes="100vw" className="visit-background" />
      <div className="visit-section content-width">
        {kicker}
        <div>
          <span className="eyebrow">Ci vediamo a Rozzano</span>
          <h2 id="visit-title">Il nostro punto<br />di incontro.</h2>
          <p>Via dei Biancospini, 4 · Rozzano (MI)</p>
          <button
            type="button"
            className="text-link booking-trigger"
            aria-haspopup="dialog"
            aria-expanded={bookingOpen}
            onClick={() => setBookingOpen(true)}
          >
            Vieni a trovarci, dai <ArrowUpRight size={17} />
          </button>
          <StaffBookingEditor />
        </div>
        <div className="visit-map">
          {mapLoaded ? (
            <iframe
              title="Mappa della sede: Via dei Biancospini 4, Rozzano"
              src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d2802.48206105437!2d9.14821617674218!3d45.38550393802996!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x4786e3955e840703%3A0xcf953330dfde366f!2sVia%20dei%20Biancospini%2C%204%2C%2020089%20Rozzano%20MI!5e0!3m2!1sit!2sit!4v1710000000000!5m2!1sit!2sit"
              loading="lazy"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
            />
          ) : preferences.maps === 'denied' ? (
            <div className="visit-map-placeholder">
              <p>
                Hai scelto di non caricare contenuti di terze parti, quindi la mappa di
                Google resta disattivata.
              </p>
              <button type="button" className="clay-button" onClick={() => setManualLoad(true)}>
                Carica solo questa volta <ArrowUpRight size={17} />
              </button>
              <p>
                Puoi riattivarla dalle{' '}
                <a href="/cookie#preferenze">preferenze cookie</a>, oppure{" "}
                <a href={directions} onClick={openDirections}>
                  aprire le indicazioni
                </a>
                .
              </p>
            </div>
          ) : (
            <div className="visit-map-placeholder">
              <p>
                La mappa è fornita da Google. Se la carichi, Google può ricevere il tuo
                indirizzo IP e impostare cookie secondo la propria informativa.
              </p>
              <button type="button" className="clay-button" onClick={loadMap}>
                Carica la mappa <ArrowUpRight size={17} />
              </button>
              <p>
                Preferisci non caricarla?{" "}
                <a href={directions} onClick={openDirections}>
                  Apri le indicazioni
                </a>
                .
              </p>
            </div>
          )}
          {mapLoaded && (
            // Dopo il caricamento il placeholder sparisce: qui resta il modo per tornare sulla scelta.
            <p className="visit-map-consent">
              Mappa caricata.{" "}
              <a href="/cookie#preferenze">Cambia le preferenze cookie</a>
            </p>
          )}
          <div className="visit-map-actions">
            <a className="clay-button light" href={directions} onClick={openDirections}>
              Come raggiungerci <ArrowUpRight size={18} />
            </a>
          </div>
          <WeeklyHours />
        </div>
      </div>
      <BookingPanel key={String(bookingOpen)} open={bookingOpen} onClose={() => setBookingOpen(false)} />
    </section>
  );
}
