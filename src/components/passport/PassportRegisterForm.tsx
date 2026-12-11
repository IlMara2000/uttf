"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";
import { normalizeUsername, usernameSuggestions } from "@/lib/passport/model";

export default function PassportRegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const eventToken = params.get("e") ?? "";

  const [eventName, setEventName] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [businessData, setBusinessData] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!eventToken) return;
    fetch(`/api/passport/register?e=${encodeURIComponent(eventToken)}`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { event?: { name: string } | null }) => setEventName(data.event?.name ?? null))
      .catch(() => undefined);
  }, [eventToken]);

  useEffect(() => {
    if (usernameTouched || !firstName || !lastName) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Proposta automatica dello username dai dati inseriti.
    setUsername(usernameSuggestions(firstName, lastName)[0] ?? "");
  }, [firstName, lastName, usernameTouched]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setSuggestions([]);
    try {
      const response = await fetch("/api/passport/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName,
          lastName,
          phone,
          email,
          username,
          ageConfirmed,
          privacy,
          marketing,
          businessData,
          eventToken,
        }),
      });
      const data = (await response.json()) as { error?: string; suggestions?: string[] };
      if (!response.ok) {
        if (data.suggestions?.length) setSuggestions(data.suggestions);
        throw new Error(data.error || "Registrazione non riuscita.");
      }
      router.replace("/passaporto/card");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Registrazione non riuscita.");
      setLoading(false);
    }
  }

  return (
    <main className="pp-shell">
      <header className="pp-topbar">
        <Link href="/passaporto" className="pp-brand">
          <ArrowLeft size={16} /> Indietro
        </Link>
      </header>

      <span className="pp-kicker">Passaporto Digitale</span>
      <h1 className="pp-title">
        Crea il tuo
        <br />
        <em>passaporto.</em>
      </h1>
      <p className="pp-lead">
        Bastano pochi dati. Il QR che ricevi resta tuo per sempre: vale per questo evento e per tutti
        quelli futuri.
      </p>

      {eventName && <p className="pp-notice good">Stai creando il passaporto per: <strong>{eventName}</strong></p>}

      <section className="pp-panel" style={{ marginTop: 16 }}>
        <form onSubmit={submit}>
          <div className="pp-row">
            <label className="pp-field">
              Nome
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" required maxLength={80} />
            </label>
            <label className="pp-field">
              Cognome
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" required maxLength={80} />
            </label>
          </div>
          <label className="pp-field">
            Numero di telefono
            <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" autoComplete="tel" required maxLength={40} placeholder="+39 333 000 0000" />
          </label>
          <label className="pp-field">
            Email
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" required maxLength={254} />
          </label>
          <label className="pp-field">
            Username
            <input
              value={username}
              onChange={(e) => {
                setUsernameTouched(true);
                setUsername(normalizeUsername(e.target.value));
              }}
              required
              minLength={3}
              maxLength={24}
              pattern="[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]"
              title="Da 3 a 24 caratteri: lettere minuscole, numeri, punto, trattino o underscore."
            />
          </label>
          {suggestions.length > 0 && (
            <>
              <p className="pp-muted" style={{ margin: "0 0 6px" }}>Questi sono liberi:</p>
              <div className="pp-chips">
                {suggestions.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="pp-chip"
                    onClick={() => {
                      setUsername(item);
                      setUsernameTouched(true);
                    }}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="pp-settings" style={{ margin: "8px 0 16px" }}>
            <label className="pp-toggle">
              <input type="checkbox" checked={ageConfirmed} onChange={(e) => setAgeConfirmed(e.target.checked)} required />
              <span>
                Confermo di avere almeno 14 anni.
                <small>
                  Il passaporto online si crea dai 14 anni. Per chi ha meno di 14 anni il passaporto si attiva scrivendo al titolare.
                </small>
              </span>
            </label>
            <label className="pp-toggle">
              <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} required />
              <span>
                Ho letto e accetto l&apos;informativa privacy.
                <small>
                  Necessario per creare il passaporto. <Link href="/privacy" className="pp-link" target="_blank">Leggi l&apos;informativa</Link>
                </small>
              </span>
            </label>
            <label className="pp-toggle">
              <input type="checkbox" checked={businessData} onChange={(e) => setBusinessData(e.target.checked)} />
              <span>
                Le imprese possono vedere email e telefono.
                <small>Facoltativo: serve solo per essere ricontattato dopo un timbro.</small>
              </span>
            </label>
            <label className="pp-toggle">
              <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
              <span>
                Voglio ricevere novità ed eventi UTTF.
                <small>Facoltativo. Puoi revocarlo in ogni momento dal passaporto.</small>
              </span>
            </label>
          </div>

          <button type="submit" className="pp-btn" disabled={loading}>
            {loading ? <Loader2 size={18} className="animate-spin" /> : <>Crea il passaporto <ArrowRight size={18} /></>}
          </button>
          {error && <p className="pp-notice error">{error}</p>}
        </form>
      </section>

      <p className="pp-muted" style={{ marginTop: 20 }}>
        Hai già un passaporto? <Link href="/passaporto" className="pp-link">Entra con username e codice</Link>.
      </p>
    </main>
  );
}
