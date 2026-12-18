"use client";

import { useEffect, useState } from "react";
import { WEEKDAYS, hhmm, type WeeklyHour } from "@/lib/bookings/model";

// Orari reali della sede: si vedono subito, anche prima della risposta del database.
const FALLBACK_HOURS: WeeklyHour[] = [
  { day_of_week: 1, is_open: true, morning_start: null, morning_end: null, afternoon_start: "15:00:00", afternoon_end: "19:00:00" },
  { day_of_week: 2, is_open: false, morning_start: null, morning_end: null, afternoon_start: null, afternoon_end: null },
  { day_of_week: 3, is_open: true, morning_start: null, morning_end: null, afternoon_start: "15:00:00", afternoon_end: "19:00:00" },
  { day_of_week: 4, is_open: false, morning_start: null, morning_end: null, afternoon_start: null, afternoon_end: null },
  { day_of_week: 5, is_open: true, morning_start: null, morning_end: null, afternoon_start: "15:00:00", afternoon_end: "19:00:00" },
  { day_of_week: 6, is_open: false, morning_start: null, morning_end: null, afternoon_start: null, afternoon_end: null },
  { day_of_week: 7, is_open: false, morning_start: null, morning_end: null, afternoon_start: null, afternoon_end: null },
];

export default function WeeklyHours() {
  const [hours, setHours] = useState<WeeklyHour[]>(FALLBACK_HOURS);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { supabase } = await import("@/lib/supabase");
        const { data, error } = await supabase
          .from("weekly_hours")
          .select("day_of_week, is_open, morning_start, morning_end, afternoon_start, afternoon_end")
          .order("day_of_week", { ascending: true });
        if (alive && !error && data?.length) setHours(data as WeeklyHour[]);
      } catch {
        /* Restano gli orari della sede già mostrati. */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const ranges = (h: WeeklyHour) => {
    const parts: string[] = [];
    if (h.morning_start && h.morning_end) parts.push(`${hhmm(h.morning_start)}–${hhmm(h.morning_end)}`);
    if (h.afternoon_start && h.afternoon_end) parts.push(`${hhmm(h.afternoon_start)}–${hhmm(h.afternoon_end)}`);
    return parts.join(" · ");
  };

  const allClosed = hours.every((h) => !h.is_open);
  // 1 = lunedì ... 7 = domenica, come `day_of_week` nel database.
  const todayNumber = new Date().getDay() || 7;
  const today = hours.find((h) => h.day_of_week === todayNumber) ?? null;

  return (
    <div className="weekly-hours" id="orari">
      <span className="eyebrow">Orari di apertura</span>
      <h3>Quando siamo in sede.</h3>
      <p>Questi sono gli orari della sede. Per venire, prenota uno slot.</p>
      {allClosed ? (
        <p className="booking-note">
          Gli orari non sono pubblicati in questo momento. Scrivici a <a href="mailto:ass.uttf@gmail.com">ass.uttf@gmail.com</a> e ti
          diciamo quando siamo in sede.
        </p>
      ) : (
        <>
          <p className="weekly-hours-today" suppressHydrationWarning>
            <span>Oggi · {WEEKDAYS[todayNumber - 1]}</span>
            <strong>
              {today === null
                ? "Orari da aggiornare"
                : today.is_open
                  ? ranges(today) || "Orari da aggiornare"
                  : "Chiuso"}
            </strong>
          </p>
          <details className="weekly-hours-week">
            <summary>Vedi tutta la settimana</summary>
            <table className="weekly-hours-table">
              <thead>
                <tr>
                  <th scope="col">Giorno</th>
                  <th scope="col">Orario</th>
                </tr>
              </thead>
              <tbody>
                {hours.map((h) => (
                  <tr key={h.day_of_week}>
                    <th scope="row">{WEEKDAYS[h.day_of_week - 1]}</th>
                    <td>{h.is_open ? ranges(h) || "Aperti — orari da aggiornare" : "Chiusi"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
      <p className="booking-note">
        Se ci sono eventi gli orari possono cambiare. Scrivici a{" "}
        <a href="mailto:ass.uttf@gmail.com">ass.uttf@gmail.com</a> per conferma.
      </p>
    </div>
  );
}
