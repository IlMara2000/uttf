"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronLeft,
  Copy,
  Loader2,
  Pencil,
  Plus,
  QrCode,
  ShieldAlert,
  Stamp,
  Store,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { getStaffRole } from "@/lib/staff-access";
import { duplicateRules, italianDate, type DuplicateRule } from "@/lib/passport/model";

type AdminEvent = {
  id: string;
  name: string;
  description: string;
  location: string;
  startsOn: string;
  endsOn: string;
  active: boolean;
  duplicateRule: DuplicateRule;
  registrationUrl: string;
  businessIds: string[];
};
type AdminBusiness = {
  id: string;
  name: string;
  contactName: string;
  email: string;
  socialUrl: string;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
};
type AdminUser = {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  phone: string;
  marketingConsent: boolean;
  businessDataConsent: boolean;
  createdAt: string;
  signupEvent: string | null;
  stamps: number;
};
type DeletionRequest = {
  id: string;
  userId: string;
  kind: string;
  note: string;
  createdAt: string;
  user: { firstName: string; lastName: string; username: string } | null;
};
type AdminStamp = {
  id: string;
  stampedOn: string;
  eventName: string;
  businessName: string;
  firstName: string;
  lastName: string;
  username: string;
};
type ViewedPassport = {
  user: { firstName: string; lastName: string; username: string; email: string; phone: string };
  total: number;
  qrSvg: string;
  stamps: { id: string; businessName: string; eventName: string; stampedOn: string }[];
};

type Tab = "events" | "businesses" | "users" | "stamps";

const FIELD =
  "w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none transition-colors focus:border-[#FF914D]";
const BTN =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#FF914D] px-4 text-sm font-semibold text-zinc-950 transition-opacity hover:opacity-90 disabled:opacity-50";
const GHOST =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950/60 px-4 text-sm font-semibold text-zinc-200 transition-colors hover:border-zinc-500 disabled:opacity-50";
const DANGER =
  "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 text-xs font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-50";

const emptyEvent = {
  id: "",
  name: "",
  description: "",
  location: "",
  startsOn: "",
  endsOn: "",
  active: true,
  duplicateRule: "business" as DuplicateRule,
  businessIds: [] as string[],
};

const emptyBusiness = {
  id: "",
  name: "",
  contactName: "",
  email: "",
  password: "",
  socialUrl: "",
  active: true,
};

export default function PassportAdmin() {
  const [tab, setTab] = useState<Tab>("events");
  const [role, setRole] = useState<"admin" | "staff" | null>(null);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [businesses, setBusinesses] = useState<AdminBusiness[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [requests, setRequests] = useState<DeletionRequest[]>([]);
  const [stamps, setStamps] = useState<AdminStamp[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [showEventForm, setShowEventForm] = useState(false);
  const [eventForm, setEventForm] = useState({ ...emptyEvent });
  const [showBusinessForm, setShowBusinessForm] = useState(false);
  const [businessForm, setBusinessForm] = useState({ ...emptyBusiness });

  const [userSearch, setUserSearch] = useState("");
  const [stampEvent, setStampEvent] = useState("");
  const [stampBusiness, setStampBusiness] = useState("");
  const [viewed, setViewed] = useState<ViewedPassport | null>(null);
  const [viewLoading, setViewLoading] = useState("");

  const request = useCallback(async (path: string, init: RequestInit = {}) => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) throw new Error("Accedi all’Area Staff per gestire il passaporto.");
    const response = await fetch(path, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
    });
    if (!response.ok) {
      let message = "Operazione non riuscita.";
      try {
        message = (await response.json()).error || message;
      } catch {
        /* risposta senza JSON */
      }
      throw new Error(message);
    }
    return response;
  }, []);

  const loadEvents = useCallback(async () => {
    const data = await (await request("/api/passport/admin/events")).json();
    setEvents((data.events ?? []) as AdminEvent[]);
  }, [request]);

  const loadBusinesses = useCallback(async () => {
    const data = await (await request("/api/passport/admin/businesses")).json();
    setBusinesses((data.businesses ?? []) as AdminBusiness[]);
  }, [request]);

  const loadUsers = useCallback(
    async (search: string) => {
      const query = search ? `?search=${encodeURIComponent(search)}` : "";
      const data = await (await request(`/api/passport/admin/users${query}`)).json();
      setUsers((data.users ?? []) as AdminUser[]);
      setRequests((data.deletionRequests ?? []) as DeletionRequest[]);
    },
    [request],
  );

  const loadStamps = useCallback(
    async (nextEvent = stampEvent, nextBusiness = stampBusiness) => {
      const params = new URLSearchParams();
      if (nextEvent) params.set("eventId", nextEvent);
      if (nextBusiness) params.set("businessId", nextBusiness);
      const data = await (await request(`/api/passport/admin/stamps?${params}`)).json();
      setStamps((data.stamps ?? []) as AdminStamp[]);
    },
    [request, stampEvent, stampBusiness],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user && active) setRole(await getStaffRole(supabase, user));
        await Promise.all([loadEvents(), loadBusinesses(), loadUsers(""), loadStamps("", "")]);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Dati non disponibili.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // Solo al montaggio: i caricamenti successivi passano dalle azioni.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startEvent(event?: AdminEvent) {
    setShowEventForm(true);
    setEventForm(
      event
        ? {
            id: event.id,
            name: event.name,
            description: event.description,
            location: event.location,
            startsOn: event.startsOn,
            endsOn: event.endsOn,
            active: event.active,
            duplicateRule: event.duplicateRule,
            businessIds: [...event.businessIds],
          }
        : { ...emptyEvent },
    );
  }

  async function saveEvent(form: React.FormEvent) {
    form.preventDefault();
    setWorking(true);
    setError("");
    setNotice("");
    try {
      await request("/api/passport/admin/events", {
        method: eventForm.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(eventForm),
      });
      await loadEvents();
      setShowEventForm(false);
      setNotice(eventForm.id ? "Evento aggiornato." : "Evento creato. Il link di registrazione è pronto.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Salvataggio non riuscito.");
    } finally {
      setWorking(false);
    }
  }

  async function toggleEvent(event: AdminEvent) {
    setWorking(true);
    setError("");
    try {
      await request("/api/passport/admin/events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...event, active: !event.active }),
      });
      await loadEvents();
      setNotice(event.active ? "Evento chiuso." : "Evento attivato.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Aggiornamento non riuscito.");
    } finally {
      setWorking(false);
    }
  }

  function startBusiness(business?: AdminBusiness) {
    setShowBusinessForm(true);
    setBusinessForm(
      business
        ? {
            id: business.id,
            name: business.name,
            contactName: business.contactName,
            email: business.email,
            password: "",
            socialUrl: business.socialUrl,
            active: business.active,
          }
        : { ...emptyBusiness },
    );
  }

  async function saveBusiness(form: React.FormEvent) {
    form.preventDefault();
    setWorking(true);
    setError("");
    setNotice("");
    try {
      await request("/api/passport/admin/businesses", {
        method: businessForm.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(businessForm),
      });
      await loadBusinesses();
      setShowBusinessForm(false);
      setNotice(
        businessForm.id
          ? "Account impresa aggiornato."
          : "Account creato. Consegna email e password all’impresa.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Salvataggio non riuscito.");
    } finally {
      setWorking(false);
    }
  }

  async function toggleBusiness(business: AdminBusiness) {
    setWorking(true);
    setError("");
    try {
      await request("/api/passport/admin/businesses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: business.id, active: !business.active }),
      });
      await loadBusinesses();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Aggiornamento non riuscito.");
    } finally {
      setWorking(false);
    }
  }

  async function viewPassport(user: AdminUser) {
    setViewLoading(user.id);
    setError("");
    try {
      const data = await (
        await request(`/api/passport/admin/users?id=${encodeURIComponent(user.id)}`)
      ).json();
      setViewed(data.passport as ViewedPassport);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Passaporto non disponibile.");
    } finally {
      setViewLoading("");
    }
  }

  async function deleteUser(user: AdminUser) {
    if (
      !window.confirm(
        `Eliminare il passaporto di @${user.username}? Timbri e consensi vengono cancellati.`,
      )
    ) {
      return;
    }
    setWorking(true);
    setError("");
    try {
      await request(`/api/passport/admin/users?id=${user.id}`, { method: "DELETE" });
      if (viewed?.user.username === user.username) setViewed(null);
      await loadUsers(userSearch);
      await loadStamps();
      setNotice("Passaporto cancellato.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cancellazione non riuscita.");
    } finally {
      setWorking(false);
    }
  }

  async function closeRequest(id: string) {
    setWorking(true);
    try {
      await request("/api/passport/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: id }),
      });
      await loadUsers(userSearch);
      setNotice("Richiesta chiusa.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Aggiornamento non riuscito.");
    } finally {
      setWorking(false);
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link di registrazione copiato.");
    } catch {
      setError("Copia non disponibile: seleziona il link a mano.");
    }
  }

  const isAdmin = role === "admin";
  const tabs: { key: Tab; label: string; icon: React.ReactNode; count: number }[] = [
    { key: "events", label: "Eventi", icon: <CalendarDays size={15} />, count: events.length },
    { key: "businesses", label: "Imprese", icon: <Store size={15} />, count: businesses.length },
    { key: "users", label: "Utenti", icon: <Users size={15} />, count: users.length },
    { key: "stamps", label: "Timbri", icon: <Stamp size={15} />, count: stamps.length },
  ];

  return (
    <main className="min-h-screen text-white p-5 md:p-10">
      <div className="mx-auto max-w-6xl">
        <Link className="mb-8 inline-flex items-center gap-2 text-zinc-400" href="/dashboard">
          <ChevronLeft size={18} /> Gestionale
        </Link>
        <p className="text-xs uppercase tracking-widest text-[#ff914d]">Area Staff / Passaporto</p>
        <h1 className="mt-3 text-3xl font-bold">Passaporto digitale</h1>
        <p className="mt-3 mb-8 max-w-3xl text-zinc-400">
          Eventi, imprese autorizzate, link di registrazione e timbri. Gli account impresa nascono
          solo qui. Il QR dell&apos;utente è permanente e contiene solo un codice opaco.
        </p>

        <nav className="mb-6 flex gap-2 overflow-x-auto" aria-label="Sezioni passaporto">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              aria-current={tab === item.key ? "page" : undefined}
              className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold ${
                tab === item.key
                  ? "border-[#FF914D] bg-[#FF914D] text-zinc-950"
                  : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
              }`}
            >
              {item.icon}
              {item.label}
              <span className={tab === item.key ? "text-zinc-800" : "text-zinc-500"}>{item.count}</span>
            </button>
          ))}
        </nav>

        {error && (
          <div className="mb-5 flex items-start justify-between gap-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            <span>{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Chiudi errore"><X size={16} /></button>
          </div>
        )}
        {notice && (
          <div className="mb-5 flex items-start justify-between gap-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice("")} aria-label="Chiudi avviso"><X size={16} /></button>
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-3 py-16 text-zinc-400">
            <Loader2 className="animate-spin" size={20} /> Caricamento passaporti…
          </div>
        ) : (
          <>
            {tab === "events" && (
              <section>
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">Eventi</h2>
                  {!showEventForm && (
                    <button type="button" className={BTN} onClick={() => startEvent()} disabled={!isAdmin}>
                      <Plus size={16} /> Nuovo evento
                    </button>
                  )}
                </div>
                {!isAdmin && (
                  <p className="mb-5 flex items-center gap-2 text-xs text-zinc-400">
                    <ShieldAlert size={14} /> Solo gli amministratori possono creare o modificare eventi e account.
                  </p>
                )}

                {showEventForm && (
                  <form onSubmit={saveEvent} className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <h3 className="font-semibold">{eventForm.id ? "Modifica evento" : "Nuovo evento"}</h3>
                      <button type="button" className={GHOST} onClick={() => setShowEventForm(false)}>
                        <X size={15} /> Chiudi
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs text-zinc-400">
                        Nome
                        <input
                          className={`${FIELD} mt-1`}
                          value={eventForm.name}
                          onChange={(e) => setEventForm({ ...eventForm, name: e.target.value })}
                          required
                          maxLength={120}
                        />
                      </label>
                      <label className="text-xs text-zinc-400">
                        Luogo
                        <input
                          className={`${FIELD} mt-1`}
                          value={eventForm.location}
                          onChange={(e) => setEventForm({ ...eventForm, location: e.target.value })}
                          maxLength={240}
                        />
                      </label>
                      <label className="text-xs text-zinc-400">
                        Inizio
                        <input
                          type="date"
                          className={`${FIELD} mt-1`}
                          value={eventForm.startsOn}
                          onChange={(e) => setEventForm({ ...eventForm, startsOn: e.target.value })}
                          required
                        />
                      </label>
                      <label className="text-xs text-zinc-400">
                        Fine
                        <input
                          type="date"
                          className={`${FIELD} mt-1`}
                          value={eventForm.endsOn}
                          onChange={(e) => setEventForm({ ...eventForm, endsOn: e.target.value })}
                          required
                        />
                      </label>
                      <label className="text-xs text-zinc-400 sm:col-span-2">
                        Descrizione
                        <textarea
                          className={`${FIELD} mt-1 min-h-20`}
                          value={eventForm.description}
                          onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })}
                          maxLength={4000}
                        />
                      </label>
                      <label className="text-xs text-zinc-400">
                        Regola anti-duplicato
                        <select
                          className={`${FIELD} mt-1`}
                          value={eventForm.duplicateRule}
                          onChange={(e) =>
                            setEventForm({ ...eventForm, duplicateRule: e.target.value as DuplicateRule })
                          }
                        >
                          {(Object.keys(duplicateRules) as DuplicateRule[]).map((rule) => (
                            <option key={rule} value={rule}>{duplicateRules[rule]}</option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-2 self-end text-sm text-zinc-300">
                        <input
                          type="checkbox"
                          checked={eventForm.active}
                          onChange={(e) => setEventForm({ ...eventForm, active: e.target.checked })}
                          className="h-4 w-4 accent-[#FF914D]"
                        />
                        Evento attivo
                      </label>
                    </div>

                    <fieldset className="mt-4">
                      <legend className="mb-2 text-xs text-zinc-400">Imprese autorizzate</legend>
                      {businesses.length === 0 ? (
                        <p className="text-xs text-zinc-500">Crea prima un account impresa.</p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {businesses.map((business) => (
                            <label key={business.id} className="flex items-center gap-2 rounded-lg border border-zinc-800 px-3 py-2 text-sm">
                              <input
                                type="checkbox"
                                checked={eventForm.businessIds.includes(business.id)}
                                onChange={(e) =>
                                  setEventForm({
                                    ...eventForm,
                                    businessIds: e.target.checked
                                      ? [...eventForm.businessIds, business.id]
                                      : eventForm.businessIds.filter((id) => id !== business.id),
                                  })
                                }
                                className="h-4 w-4 accent-[#FF914D]"
                              />
                              {business.name}
                              {!business.active && <span className="text-xs text-zinc-500">(disattivata)</span>}
                            </label>
                          ))}
                        </div>
                      )}
                    </fieldset>

                    <button type="submit" className={`${BTN} mt-5`} disabled={working}>
                      {working ? <Loader2 size={16} className="animate-spin" /> : <Pencil size={16} />}
                      {eventForm.id ? "Salva modifiche" : "Crea evento"}
                    </button>
                  </form>
                )}

                {events.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-sm text-zinc-400">
                    Nessun evento. Creane uno per aprire le registrazioni.
                  </p>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    {events.map((event) => (
                      <article key={event.id} className="rounded-2xl border border-zinc-800 bg-zinc-900/30 p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <span className={`text-[10px] font-bold uppercase tracking-widest ${event.active ? "text-emerald-400" : "text-zinc-500"}`}>
                              {event.active ? "Attivo" : "Chiuso"}
                            </span>
                            <h3 className="mt-1 text-lg font-semibold">{event.name}</h3>
                            <p className="text-xs text-zinc-400">
                              {italianDate(event.startsOn)} – {italianDate(event.endsOn)}
                              {event.location ? ` · ${event.location}` : ""}
                            </p>
                          </div>
                          <button type="button" className={GHOST} onClick={() => startEvent(event)} disabled={!isAdmin || working}>
                            <Pencil size={14} /> Modifica
                          </button>
                        </div>
                        <p className="mt-3 text-xs text-zinc-400">{duplicateRules[event.duplicateRule]}</p>
                        <p className="mt-1 text-xs text-zinc-500">
                          {event.businessIds.length} imprese · {event.businessIds.length === 0 ? "nessuna autorizzata" : "autorizzate"}
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button type="button" className={GHOST} onClick={() => copyLink(event.registrationUrl)}>
                            <Copy size={14} /> Copia link
                          </button>
                          <button type="button" className={GHOST} onClick={() => toggleEvent(event)} disabled={!isAdmin || working}>
                            {event.active ? "Chiudi evento" : "Riattiva"}
                          </button>
                        </div>
                        <p className="mt-3 break-all font-mono text-[10px] text-zinc-500">{event.registrationUrl}</p>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}

            {tab === "businesses" && (
              <section>
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">Imprese</h2>
                  {!showBusinessForm && (
                    <button type="button" className={BTN} onClick={() => startBusiness()} disabled={!isAdmin}>
                      <Plus size={16} /> Nuovo account impresa
                    </button>
                  )}
                </div>
                {!isAdmin && (
                  <p className="mb-5 flex items-center gap-2 text-xs text-zinc-400">
                    <ShieldAlert size={14} /> La creazione degli account impresa è riservata all&apos;amministrazione.
                  </p>
                )}

                {showBusinessForm && (
                  <form onSubmit={saveBusiness} className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <h3 className="font-semibold">{businessForm.id ? "Modifica impresa" : "Nuovo account impresa"}</h3>
                      <button type="button" className={GHOST} onClick={() => setShowBusinessForm(false)}>
                        <X size={15} /> Chiudi
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs text-zinc-400">
                        Nome attività
                        <input className={`${FIELD} mt-1`} value={businessForm.name} onChange={(e) => setBusinessForm({ ...businessForm, name: e.target.value })} required maxLength={120} />
                      </label>
                      <label className="text-xs text-zinc-400">
                        Referente
                        <input className={`${FIELD} mt-1`} value={businessForm.contactName} onChange={(e) => setBusinessForm({ ...businessForm, contactName: e.target.value })} required maxLength={120} />
                      </label>
                      <label className="text-xs text-zinc-400">
                        Email
                        <input type="email" className={`${FIELD} mt-1`} value={businessForm.email} onChange={(e) => setBusinessForm({ ...businessForm, email: e.target.value })} required maxLength={254} />
                      </label>
                      <label className="text-xs text-zinc-400">
                        {businessForm.id ? "Nuova password (facoltativa)" : "Password"}
                        <input
                          type="password"
                          className={`${FIELD} mt-1`}
                          value={businessForm.password}
                          onChange={(e) => setBusinessForm({ ...businessForm, password: e.target.value })}
                          required={!businessForm.id}
                          minLength={businessForm.id ? 0 : 10}
                          maxLength={200}
                          autoComplete="new-password"
                        />
                      </label>
                      <label className="text-xs text-zinc-400 sm:col-span-2">
                        Profilo social (facoltativo)
                        <input className={`${FIELD} mt-1`} value={businessForm.socialUrl} onChange={(e) => setBusinessForm({ ...businessForm, socialUrl: e.target.value })} maxLength={300} placeholder="https://instagram.com/nome-impresa" />
                      </label>
                      <label className="flex items-center gap-2 text-sm text-zinc-300">
                        <input type="checkbox" checked={businessForm.active} onChange={(e) => setBusinessForm({ ...businessForm, active: e.target.checked })} className="h-4 w-4 accent-[#FF914D]" />
                        Account attivo
                      </label>
                    </div>
                    <button type="submit" className={`${BTN} mt-5`} disabled={working}>
                      {working ? <Loader2 size={16} className="animate-spin" /> : <Pencil size={16} />}
                      {businessForm.id ? "Salva modifiche" : "Crea account"}
                    </button>
                  </form>
                )}

                {businesses.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-sm text-zinc-400">
                    Nessuna impresa. Crea il primo account e consegna le credenziali.
                  </p>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    {businesses.map((business) => (
                      <article key={business.id} className="rounded-2xl border border-zinc-800 bg-zinc-900/30 p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <span className={`text-[10px] font-bold uppercase tracking-widest ${business.active ? "text-emerald-400" : "text-zinc-500"}`}>
                              {business.active ? "Attiva" : "Disattivata"}
                            </span>
                            <h3 className="mt-1 text-lg font-semibold">{business.name}</h3>
                            <p className="text-xs text-zinc-400">{business.contactName} · {business.email}</p>
                            {business.socialUrl && (
                              <a href={business.socialUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs text-[#FF914D] underline">
                                Profilo social
                              </a>
                            )}
                          </div>
                        </div>
                        <p className="mt-3 text-xs text-zinc-500">
                          Ultimo accesso: {business.lastLoginAt ? italianDate(business.lastLoginAt) : "mai"}
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button type="button" className={GHOST} onClick={() => startBusiness(business)} disabled={!isAdmin || working}>
                            <Pencil size={14} /> Modifica
                          </button>
                          <button type="button" className={GHOST} onClick={() => toggleBusiness(business)} disabled={!isAdmin || working}>
                            {business.active ? "Disattiva" : "Attiva"}
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}

            {tab === "users" && (
              <section>
                <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                  <h2 className="text-lg font-semibold">Utenti e passaporti</h2>
                  <form
                    className="flex gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      setWorking(true);
                      setError("");
                      loadUsers(userSearch)
                        .catch((e) => setError(e instanceof Error ? e.message : "Ricerca non riuscita."))
                        .finally(() => setWorking(false));
                    }}
                  >
                    <input
                      className={FIELD}
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Nome, username o email"
                      maxLength={100}
                    />
                    <button type="submit" className={GHOST} disabled={working}>Cerca</button>
                  </form>
                </div>

                {requests.length > 0 && (
                  <div className="mb-6 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-amber-200">
                      <ShieldAlert size={16} /> Richieste di cancellazione
                    </h3>
                    <div className="grid gap-2">
                      {requests.map((item) => (
                        <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/20 px-3 py-2 text-sm">
                          <span>
                            {item.user ? `${item.user.firstName} ${item.user.lastName} (@${item.user.username})` : "Utente"}
                            <span className="ml-2 text-xs text-zinc-400">{italianDate(item.createdAt)}</span>
                            {item.note && <span className="ml-2 block text-xs text-zinc-400">{item.note}</span>}
                          </span>
                          <span className="flex gap-2">
                            <button type="button" className={GHOST} onClick={() => closeRequest(item.id)} disabled={working}>
                              Segna gestita
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                className={DANGER}
                                onClick={() => {
                                  const user = users.find((candidate) => candidate.id === item.userId);
                                  if (user) void deleteUser(user);
                                }}
                                disabled={working}
                              >
                                <Trash2 size={13} /> Cancella
                              </button>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {viewed && (
                  <div className="mb-6 rounded-2xl border border-[#FF914D]/40 bg-zinc-900/40 p-5">
                    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-[#FF914D]">Passaporto</span>
                        <h3 className="text-lg font-semibold">
                          {viewed.user.firstName} {viewed.user.lastName} · @{viewed.user.username}
                        </h3>
                        <p className="text-xs text-zinc-400">
                          {viewed.user.email} · {viewed.user.phone} · {viewed.total} timbri
                        </p>
                      </div>
                      <button type="button" className={GHOST} onClick={() => setViewed(null)}>
                        <X size={15} /> Chiudi
                      </button>
                    </div>
                    <div className="grid gap-5 sm:grid-cols-[200px_1fr] sm:items-start">
                      <div className="aspect-square rounded-xl bg-white p-3" dangerouslySetInnerHTML={{ __html: viewed.qrSvg }} />
                      <div>
                        {viewed.stamps.length === 0 ? (
                          <p className="text-sm text-zinc-400">Nessun timbro.</p>
                        ) : (
                          viewed.stamps.map((stamp) => (
                            <div key={stamp.id} className="flex items-center justify-between gap-3 border-b border-zinc-800 py-2 text-sm">
                              <span>
                                <strong className="block">{stamp.businessName}</strong>
                                <span className="text-xs text-zinc-400">{stamp.eventName}</span>
                              </span>
                              <span className="whitespace-nowrap text-xs text-zinc-400">{italianDate(stamp.stampedOn)}</span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {users.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-sm text-zinc-400">
                    Nessun passaporto registrato.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-zinc-800">
                    <table className="min-w-full text-left text-sm">
                      <thead className="bg-zinc-900/60 text-xs uppercase tracking-wide text-zinc-400">
                        <tr>
                          <th className="px-4 py-3">Utente</th>
                          <th className="px-4 py-3">Contatti</th>
                          <th className="px-4 py-3">Consensi</th>
                          <th className="px-4 py-3">Timbri</th>
                          <th className="px-4 py-3">Registrato</th>
                          <th className="px-4 py-3" />
                        </tr>
                      </thead>
                      <tbody>
                        {users.map((user) => (
                          <tr key={user.id} className="border-t border-zinc-800/80">
                            <td className="px-4 py-3">
                              <strong className="block">{user.firstName} {user.lastName}</strong>
                              <span className="text-xs text-[#FF914D]">@{user.username}</span>
                              {user.signupEvent && <span className="mt-1 block text-[10px] text-zinc-500">da {user.signupEvent}</span>}
                            </td>
                            <td className="px-4 py-3 text-xs text-zinc-300">
                              {user.email}
                              <br />
                              {user.phone}
                            </td>
                            <td className="px-4 py-3 text-xs">
                              <span className={user.businessDataConsent ? "text-emerald-400" : "text-zinc-500"}>Contatti imprese</span>
                              <br />
                              <span className={user.marketingConsent ? "text-emerald-400" : "text-zinc-500"}>Newsletter</span>
                            </td>
                            <td className="px-4 py-3 font-semibold">{user.stamps}</td>
                            <td className="px-4 py-3 text-xs text-zinc-400">{italianDate(user.createdAt)}</td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex justify-end gap-2">
                                <button type="button" className={GHOST} onClick={() => viewPassport(user)} disabled={viewLoading === user.id}>
                                  {viewLoading === user.id ? <Loader2 size={13} className="animate-spin" /> : <QrCode size={13} />}
                                </button>
                                {isAdmin && (
                                  <button type="button" className={DANGER} onClick={() => deleteUser(user)} disabled={working}>
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {tab === "stamps" && (
              <section>
                <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                  <h2 className="text-lg font-semibold">Timbri</h2>
                  <div className="flex flex-wrap gap-2">
                    <select
                      className={FIELD}
                      value={stampEvent}
                      onChange={(e) => {
                        setStampEvent(e.target.value);
                        setWorking(true);
                        loadStamps(e.target.value, stampBusiness)
                          .catch((err) => setError(err instanceof Error ? err.message : "Filtro non riuscito."))
                          .finally(() => setWorking(false));
                      }}
                      aria-label="Filtra per evento"
                    >
                      <option value="">Tutti gli eventi</option>
                      {events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
                    </select>
                    <select
                      className={FIELD}
                      value={stampBusiness}
                      onChange={(e) => {
                        setStampBusiness(e.target.value);
                        setWorking(true);
                        loadStamps(stampEvent, e.target.value)
                          .catch((err) => setError(err instanceof Error ? err.message : "Filtro non riuscito."))
                          .finally(() => setWorking(false));
                      }}
                      aria-label="Filtra per impresa"
                    >
                      <option value="">Tutte le imprese</option>
                      {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
                    </select>
                  </div>
                </div>

                {stamps.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-700 p-8 text-center text-sm text-zinc-400">
                    <QrCode size={24} className="mx-auto mb-3 text-zinc-600" />
                    Nessun timbro con questi filtri.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-zinc-800">
                    <table className="min-w-full text-left text-sm">
                      <thead className="bg-zinc-900/60 text-xs uppercase tracking-wide text-zinc-400">
                        <tr>
                          <th className="px-4 py-3">Data</th>
                          <th className="px-4 py-3">Utente</th>
                          <th className="px-4 py-3">Impresa</th>
                          <th className="px-4 py-3">Evento</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stamps.map((stamp) => (
                          <tr key={stamp.id} className="border-t border-zinc-800/80">
                            <td className="px-4 py-3 whitespace-nowrap text-zinc-300">{italianDate(stamp.stampedOn)}</td>
                            <td className="px-4 py-3">
                              <strong className="block">{stamp.firstName} {stamp.lastName}</strong>
                              <span className="text-xs text-zinc-400">@{stamp.username}</span>
                            </td>
                            <td className="px-4 py-3">{stamp.businessName}</td>
                            <td className="px-4 py-3">{stamp.eventName}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
