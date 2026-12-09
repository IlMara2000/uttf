"use client";

import { useEffect, useState } from "react";

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function PwaInstall({ label = "Installa l’app" }: { label?: string }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [hint, setHint] = useState("");

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  async function install() {
    if (!prompt) {
      setHint('Apri il menu del browser e scegli "Aggiungi alla schermata Home" o "Installa app".');
      return;
    }
    await prompt.prompt();
    setPrompt(null);
    setHint("");
  }

  return (
    <div className="pp-install">
      <button type="button" className="pp-btn ghost small" onClick={install}>
        {label}
      </button>
      {hint && <p>{hint}</p>}
    </div>
  );
}
