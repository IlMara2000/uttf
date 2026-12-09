"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, MailCheck } from "lucide-react";
import PwaInstall from "./PwaInstall";

export default function PassportLogin() {
  const router = useRouter();
  const [step, setStep] = useState<"identify" | "code">("identify");
  const [identifier, setIdentifier] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [devCode, setDevCode] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/passport/me", { cache: "no-store" })
      .then((response) => {
        if (response.ok && active) router.replace("/passaporto/card");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [router]);

  async function requestCode(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/passport/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier }),
      });
      const data = (await response.json()) as { error?: string; devCode?: string };
      if (!response.ok) throw new Error(data.error || "Invio non riuscito.");
      setStep("code");
      setInfo(
        data.devCode
          ? "Provider email non configurato in sviluppo: usa il codice qui sotto."
          : "Ti abbiamo inviato un codice di 6 cifre. Controlla anche lo spam.",
      );
      setDevCode(data.devCode ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invio non riuscito.");
    } finally {
      setLoading(false);
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/passport/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, code }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Codice non valido.");
      router.replace("/passaporto/card");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Codice non valido.");
      setLoading(false);
    }
  }

  return (
    <main className="pp-shell">
      <header className="pp-topbar">
        <span className="pp-brand">
          <span>UT</span> Passaporto
        </span>
        <PwaInstall />
      </header>

      <span className="pp-kicker">Under The Tower Factory</span>
      <h1 className="pp-title">
        Il tuo passaporto.
        <br />
        <em>Ogni evento</em>
        <br />
        lascia il segno.
      </h1>
      <p className="pp-lead">
        Un QR personale e permanente. Un timbro per ogni impresa che incontri. Nessuna password: entri
        con lo username e un codice che arriva sulla tua email.
      </p>

      <section className="pp-panel" aria-labelledby="passport-access">
        <h2 id="passport-access" className="pp-kicker" style={{ marginBottom: 14 }}>
          {step === "identify" ? "Entra nel passaporto" : "Inserisci il codice"}
        </h2>

        {step === "identify" ? (
          <form onSubmit={requestCode}>
            <label className="pp-field">
              Username o email
              <input
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                autoComplete="username"
                placeholder="mario.rossi"
                required
                minLength={3}
              />
            </label>
            <button type="submit" className="pp-btn" disabled={loading}>
              {loading ? <Loader2 size={18} className="animate-spin" /> : <>Ricevi il codice <ArrowRight size={18} /></>}
            </button>
          </form>
        ) : (
          <form onSubmit={verify}>
            <p className="pp-muted" style={{ marginTop: 0 }}>
              <MailCheck size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              {info}
            </p>
            {devCode && (
              <p className="pp-notice good">
                Codice di sviluppo: <strong>{devCode}</strong>
              </p>
            )}
            <label className="pp-field" style={{ marginTop: 14 }}>
              Codice a 6 cifre
              <input
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                required
                minLength={6}
                maxLength={6}
              />
            </label>
            <button type="submit" className="pp-btn" disabled={loading || code.length !== 6}>
              {loading ? <Loader2 size={18} className="animate-spin" /> : "Apri il passaporto"}
            </button>
            <button
              type="button"
              className="pp-link"
              style={{ marginTop: 14, background: "none", border: 0, padding: 0, cursor: "pointer" }}
              onClick={() => {
                setStep("identify");
                setCode("");
                setInfo("");
                setDevCode("");
                setError("");
              }}
            >
              Usa un altro username
            </button>
          </form>
        )}

        {error && <p className="pp-notice error">{error}</p>}
      </section>

      <p className="pp-muted" style={{ marginTop: 22, textAlign: "center" }}>
        Non hai ancora il passaporto? <Link href="/passaporto/registrazione" className="pp-link">Crealo ora</Link>
      </p>
      <p className="pp-muted" style={{ textAlign: "center", fontSize: 11 }}>
        I dati sono trattati secondo l&apos;<Link href="/privacy" className="pp-link">informativa privacy</Link>.
      </p>
    </main>
  );
}
