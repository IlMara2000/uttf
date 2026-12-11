"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2, LogOut, ScanLine, ShieldCheck, Stamp } from "lucide-react";
import { italianDate } from "@/lib/passport/model";
import PwaInstall from "./PwaInstall";

/** jsQR serve solo quando l'impresa apre la fotocamera: arriva a parte. */
const QrScanner = dynamic(() => import("./QrScanner"), {
  ssr: false,
  loading: () => <p className="pp-notice">Carico la fotocamera…</p>,
});

type Business = { id: string; name: string; contactName: string; email: string; socialUrl: string };
type BusinessEvent = { id: string; name: string; location: string; startsOn: string; endsOn: string; openToday: boolean };
type Session = { business: Business; events: BusinessEvent[]; today: string };
type StampRow = {
  id: string;
  stampedOn: string;
  eventName: string;
  firstName: string;
  lastName: string;
  username: string;
  email: string | null;
  phone: string | null;
  contactShared: boolean;
};
type ScanResult = {
  stamp: { id: string; stampedOn: string; eventName: string; businessName: string };
  user: { firstName: string; lastName: string; username: string; email: string | null; phone: string | null };
};

export default function BusinessPortal() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<"scan" | "stamps">("scan");
  const [eventId, setEventId] = useState("");
  const [filterEvent, setFilterEvent] = useState("");
  const [manualToken, setManualToken] = useState("");
  const [scanError, setScanError] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [stamps, setStamps] = useState<StampRow[]>([]);
  const [stampsLoading, setStampsLoading] = useState(false);

  const loadSession = useCallback(async () => {
    try {
      const response = await fetch("/api/impresa/session", { cache: "no-store" });
      if (response.status === 401) {
        setSession(null);
        return;
      }
      const data = (await response.json()) as Session & { error?: string };
      if (!response.ok) throw new Error(data.error || "Sessione non disponibile.");
      setSession(data);
      const firstOpen = data.events.find((event) => event.openToday) ?? data.events[0];
      setEventId((current) => current || firstOpen?.id || "");
    } catch {
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Verifica della sessione impresa al montaggio.
    void loadSession();
  }, [loadSession]);

  const loadStamps = useCallback(async (selectedEvent: string) => {
    setStampsLoading(true);
    try {
      const query = selectedEvent ? `?eventId=${encodeURIComponent(selectedEvent)}` : "";
      const response = await fetch(`/api/impresa/stamps${query}`, { cache: "no-store" });
      if (response.status === 401) {
        setSession(null);
        return;
      }
      const data = (await response.json()) as { stamps?: StampRow[] };
      setStamps(data.stamps ?? []);
    } catch {
      setStamps([]);
    } finally {
      setStampsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Le timbrature seguono il filtro scelto.
    if (tab === "stamps") void loadStamps(filterEvent);
  }, [session, tab, filterEvent, loadStamps]);

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const response = await fetch("/api/impresa/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Accesso non riuscito.");
      setPassword("");
      await loadSession();
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : "Accesso non riuscito.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function logout() {
    await fetch("/api/impresa/session", { method: "DELETE" }).catch(() => undefined);
    setSession(null);
    setResult(null);
    setStamps([]);
  }

  async function scanToken(raw: string) {
    const token = raw.trim().toUpperCase();
    if (!token) return;
    if (!eventId) {
      setScanError("Scegli l’evento prima di timbrare.");
      return;
    }
    setScanError("");
    setResult(null);
    try {
      const response = await fetch("/api/impresa/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, eventId }),
      });
      const data = (await response.json()) as ScanResult & { error?: string };
      if (!response.ok) throw new Error(data.error || "Timbro non registrato.");
      setResult(data);
      setManualToken("");
      if (tab === "stamps") void loadStamps(filterEvent);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "Timbro non registrato.");
    }
  }

  if (loading) {
    return (
      <main className="biz-shell" style={{ display: "grid", placeItems: "center", minHeight: "70dvh" }}>
        <Loader2 className="animate-spin" size={30} aria-label="Caricamento" />
      </main>
    );
  }

  if (!session) {
    return (
      <main className="biz-shell">
        <header className="pp-topbar">
          <span className="pp-brand"><span>UT</span> Portale imprese</span>
          <PwaInstall label="Installa il portale" />
        </header>
        <span className="pp-kicker">Area riservata Under The Tower</span>
        <h1 className="pp-title">
          Timbra.
          <br />
          <em>Fai crescere</em>
          <br />
          la community.
        </h1>
        <p className="pp-lead">
          Accedi con le credenziali create dallo staff UTTF. La sessione resta attiva 24 ore, poi ti
          chiediamo di rientrare.
        </p>
        <section className="pp-panel">
          <form onSubmit={login}>
            <label className="pp-field">
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                required
              />
            </label>
            <label className="pp-field">
              Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <button type="submit" className="pp-btn" disabled={authLoading}>
              {authLoading ? <Loader2 size={18} className="animate-spin" /> : "Entra nel portale"}
            </button>
            {authError && <p className="pp-notice error">{authError}</p>}
          </form>
        </section>
        <p className="pp-muted" style={{ marginTop: 18 }}>
          Non hai un account? Gli account impresa vengono creati solo dall&apos;amministrazione UTTF.
        </p>
      </main>
    );
  }

  const selectedEvent = session.events.find((event) => event.id === eventId) ?? null;

  return (
    <main className="biz-shell">
      <header className="biz-header">
        <div>
          <span className="pp-kicker">Portale imprese</span>
          <b>{session.business.name}</b>
          <small>{session.business.contactName} · {session.business.email}</small>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <PwaInstall label="Installa" />
          <button type="button" className="biz-logout" onClick={logout}>
            <LogOut size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} /> Esci
          </button>
        </div>
      </header>

      <div className="biz-tabs" role="tablist" aria-label="Sezioni portale impresa">
        <button type="button" role="tab" aria-selected={tab === "scan"} onClick={() => setTab("scan")}>
          <ScanLine size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} /> Scanner
        </button>
        <button type="button" role="tab" aria-selected={tab === "stamps"} onClick={() => setTab("stamps")}>
          <Stamp size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} /> Timbrature
        </button>
      </div>

      {tab === "scan" && (
        <section>
          <label className="biz-field">
            Evento
            <select value={eventId} onChange={(event) => setEventId(event.target.value)}>
              <option value="">Scegli un evento</option>
              {session.events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name} {event.openToday ? "· aperto oggi" : "· fuori data"}
                </option>
              ))}
            </select>
          </label>

          {selectedEvent && (
            <p className="biz-event-note">
              <span>
                <strong>{selectedEvent.name}</strong>
                <br />
                {italianDate(selectedEvent.startsOn)} – {italianDate(selectedEvent.endsOn)}
              </span>
              <span style={{ color: selectedEvent.openToday ? "#7fe0a7" : "#ffb4b4" }}>
                {selectedEvent.openToday ? "Attivo oggi" : "Non attivo oggi"}
              </span>
            </p>
          )}

          {session.events.length === 0 && (
            <p className="pp-notice">
              Nessun evento assegnato a questa attività. Chiedi allo staff UTTF di associarla a un
              evento.
            </p>
          )}

          <QrScanner onDetected={scanToken} disabled={!selectedEvent?.openToday} />

          <form
            className="biz-manual"
            onSubmit={(event) => {
              event.preventDefault();
              void scanToken(manualToken);
            }}
          >
            <input
              value={manualToken}
              onChange={(event) => setManualToken(event.target.value.toUpperCase())}
              placeholder="Codice passaporto"
              aria-label="Codice passaporto"
              maxLength={40}
            />
            <button type="submit">Timbra</button>
          </form>
          <p className="pp-muted" style={{ marginTop: 8 }}>
            Se la fotocamera non legge il QR, scrivi il codice che compare sotto il QR stesso.
          </p>

          {scanError && <p className="pp-notice error">{scanError}</p>}

          {result && (
            <div className="biz-result">
              <b>{result.user.firstName} {result.user.lastName}</b>
              <span>@{result.user.username} · {result.stamp.eventName}</span>
              <span>Timbro registrato il {italianDate(result.stamp.stampedOn)}</span>
              <span className="biz-contact">
                <ShieldCheck size={12} style={{ verticalAlign: "-1px", marginRight: 4 }} />
                {result.user.email || result.user.phone
                  ? `${result.user.email ?? ""} ${result.user.phone ?? ""}`.trim()
                  : "L’utente non ha condiviso i contatti con le imprese."}
              </span>
            </div>
          )}
        </section>
      )}

      {tab === "stamps" && (
        <section>
          <label className="biz-field">
            Filtra per evento
            <select value={filterEvent} onChange={(event) => setFilterEvent(event.target.value)}>
              <option value="">Tutti gli eventi</option>
              {session.events.map((event) => (
                <option key={event.id} value={event.id}>{event.name}</option>
              ))}
            </select>
          </label>

          {stampsLoading ? (
            <p className="pp-muted"><Loader2 size={15} className="animate-spin" /> Caricamento…</p>
          ) : stamps.length === 0 ? (
            <div className="pp-empty">Nessuna timbratura per ora.</div>
          ) : (
            <div>
              {stamps.map((stamp) => (
                <article key={stamp.id} className="biz-stamp-row">
                  <div>
                    <b>{stamp.firstName} {stamp.lastName}</b>
                    <small>@{stamp.username} · {stamp.eventName}</small>
                    <span className="biz-contact">
                      {stamp.contactShared
                        ? [stamp.email, stamp.phone].filter(Boolean).join(" · ")
                        : "Contatti non condivisi"}
                    </span>
                  </div>
                  <time dateTime={stamp.stampedOn}>{italianDate(stamp.stampedOn)}</time>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
