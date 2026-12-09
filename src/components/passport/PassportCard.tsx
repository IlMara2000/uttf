"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, LogOut, QrCode, ShieldCheck, Stamp } from "lucide-react";
import { italianDate } from "@/lib/passport/model";
import PwaInstall from "./PwaInstall";

type PassportData = {
  user: {
    firstName: string;
    lastName: string;
    username: string;
    email: string;
    phone: string;
    marketingConsent: boolean;
    businessDataConsent: boolean;
    memberSince: string;
    signupEvent: string | null;
  };
  qrSvg: string;
  total: number;
  stamps: { id: string; businessName: string; eventName: string; stampedOn: string }[];
};

export default function PassportCard() {
  const router = useRouter();
  const [passport, setPassport] = useState<PassportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/passport/me", { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/passaporto");
        return;
      }
      const data = (await response.json()) as { passport?: PassportData; error?: string };
      if (!response.ok || !data.passport) throw new Error(data.error || "Passaporto non disponibile.");
      setPassport(data.passport);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Passaporto non disponibile.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Caricamento iniziale del passaporto dal server.
    void load();
  }, [load]);

  async function saveConsents(next: { marketing: boolean; businessData: boolean }) {
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch("/api/passport/consents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!response.ok) throw new Error("Consensi non aggiornati.");
      setPassport((current) =>
        current
          ? {
              ...current,
              user: {
                ...current.user,
                marketingConsent: next.marketing,
                businessDataConsent: next.businessData,
              },
            }
          : current,
      );
      setNotice("Preferenze aggiornate.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Consensi non aggiornati.");
    } finally {
      setSaving(false);
    }
  }

  async function requestDeletion() {
    if (!window.confirm("Vuoi chiedere la cancellazione del passaporto? Lo staff UTTF gestirà la richiesta.")) {
      return;
    }
    try {
      const response = await fetch("/api/passport/data-request", { method: "POST" });
      if (!response.ok) throw new Error("Richiesta non inviata.");
      setNotice("Richiesta di cancellazione inviata allo staff UTTF.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Richiesta non inviata.");
    }
  }

  async function logout() {
    await fetch("/api/passport/me", { method: "DELETE" }).catch(() => undefined);
    router.replace("/passaporto");
  }

  if (loading) {
    return (
      <main className="pp-shell" style={{ display: "grid", placeItems: "center", minHeight: "70dvh" }}>
        <Loader2 className="animate-spin" size={30} aria-label="Caricamento" />
      </main>
    );
  }

  if (!passport) {
    return (
      <main className="pp-shell">
        <p className="pp-notice error">{error || "Passaporto non disponibile."}</p>
        <Link href="/passaporto" className="pp-link">Torna all&apos;accesso</Link>
      </main>
    );
  }

  const { user, stamps, qrSvg, total } = passport;

  return (
    <main className="pp-shell pp-wide">
      <header className="pp-topbar">
        <span className="pp-brand">
          <span>UT</span> Passaporto
        </span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <PwaInstall />
          <button type="button" className="pp-btn ghost small" onClick={logout} aria-label="Esci">
            <LogOut size={15} />
          </button>
        </div>
      </header>

      <div className="pp-passport-grid">
        <section className="pp-pass" aria-label="Tessera del passaporto">
          <div className="pp-pass-head">
            <div>
              <b>Passaporto</b>
              <small>Under The Tower Factory</small>
            </div>
            <span className="pp-pass-badge">Permanente</span>
          </div>

          <div className="pp-holder">
            <strong>{user.firstName} {user.lastName}</strong>
            <span>@{user.username}</span>
          </div>

          <div className="pp-qr-frame" dangerouslySetInnerHTML={{ __html: qrSvg }} />

          <div className="pp-pass-foot">
            <span>Membro dal {italianDate(user.memberSince)}</span>
            <span className="pp-total">
              <b>{total}</b>
              <em>timbri raccolti</em>
            </span>
          </div>
        </section>

        <div>
          <div className="pp-section-title">
            <h2>Timbri</h2>
            <span>{total === 1 ? "1 timbro" : `${total} timbri`}</span>
          </div>

          {stamps.length === 0 ? (
            <div className="pp-empty">
              <Stamp size={26} style={{ margin: "0 auto 10px", opacity: 0.7 }} />
              Il passaporto è pronto. Al prossimo evento, mostra il QR a un&apos;impresa autorizzata:
              il primo timbro arriva qui.
            </div>
          ) : (
            <div className="pp-stamps">
              {stamps.map((stamp) => (
                <article key={stamp.id} className="pp-stamp">
                  <span className="pp-stamp-icon"><Stamp size={18} /></span>
                  <div>
                    <b>{stamp.businessName}</b>
                    <small>{stamp.eventName}</small>
                  </div>
                  <time dateTime={stamp.stampedOn}>{italianDate(stamp.stampedOn)}</time>
                </article>
              ))}
            </div>
          )}

          <div className="pp-section-title">
            <h2>Privacy</h2>
            <span><ShieldCheck size={13} style={{ verticalAlign: "-2px" }} /> tu decidi</span>
          </div>

          <div className="pp-settings">
            <label className="pp-toggle">
              <input
                type="checkbox"
                checked={user.businessDataConsent}
                disabled={saving}
                onChange={(event) =>
                  saveConsents({ marketing: user.marketingConsent, businessData: event.target.checked })
                }
              />
              <span>
                Condividi email e telefono con le imprese che ti timbrano.
                <small>Senza consenso vedono solo nome e username del timbro.</small>
              </span>
            </label>
            <label className="pp-toggle">
              <input
                type="checkbox"
                checked={user.marketingConsent}
                disabled={saving}
                onChange={(event) =>
                  saveConsents({ marketing: event.target.checked, businessData: user.businessDataConsent })
                }
              />
              <span>
                Novità ed eventi Under The Tower.
                <small>Comunicazioni facoltative. Revoca quando vuoi.</small>
              </span>
            </label>
          </div>

          <div className="pp-actions">
            <a className="pp-btn ghost small" href="/api/passport/export">Scarica i miei dati</a>
            <button type="button" className="pp-btn danger small" onClick={requestDeletion}>
              Chiedi la cancellazione
            </button>
          </div>

          {notice && <p className="pp-notice good">{notice}</p>}

          <div className="pp-section-title">
            <h2>App</h2>
            <span><QrCode size={13} style={{ verticalAlign: "-2px" }} /> sempre con te</span>
          </div>
          <ol className="pp-steps">
            <li><b>1</b> Aggiungi il passaporto alla schermata Home o al desktop.</li>
            <li><b>2</b> Si apre direttamente sulla tua tessera, senza passare dal sito.</li>
            <li><b>3</b> La sessione resta attiva in modo sicuro sul dispositivo.</li>
          </ol>
          <p className="pp-muted" style={{ marginTop: 12 }}>
            Utente: <strong>@{user.username}</strong> · {user.email}
          </p>
        </div>
      </div>
    </main>
  );
}
