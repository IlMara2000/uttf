"use client";

import { useEffect } from "react";

/** Registra il service worker della singola app (solo in produzione). */
export default function PwaRegister({ script, scope }: { script: string; scope: string }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(script, { scope }).catch(() => {
      /* l’app funziona anche senza service worker */
    });
  }, [script, scope]);

  return null;
}
