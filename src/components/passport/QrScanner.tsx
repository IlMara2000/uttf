"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, CameraOff, Loader2 } from "lucide-react";

/**
 * Scanner QR per telefono e desktop.
 *
 * `BarcodeDetector` non esiste su Safari iOS, quindi la lettura avviene sempre
 * con jsQR sui fotogrammi disegnati su canvas: funziona su Safari, Chrome e
 * Firefox con lo stesso percorso. La fotocamera richiede HTTPS (o localhost).
 */

const SCAN_INTERVAL_MS = 200;
const MAX_FRAME_WIDTH = 640;

function cameraErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Permesso fotocamera negato. Aprilo dalle impostazioni del browser e riprova.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "Nessuna fotocamera disponibile su questo dispositivo.";
  }
  if (name === "NotReadableError" || name === "AbortError") {
    return "La fotocamera è occupata da un’altra app. Chiudila e riprova.";
  }
  return "Fotocamera non disponibile. Serve una connessione sicura (HTTPS).";
}

/** Prove in ordine: ambiente posteriore, poi qualsiasi fotocamera. */
async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException("getUserMedia non disponibile", "NotSupportedError");
  }
  const attempts: MediaStreamConstraints[] = [
    {
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    },
    { video: { facingMode: "environment" }, audio: false },
    { video: true, audio: false },
  ];
  let lastError: unknown = null;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new DOMException("Fotocamera non disponibile", "NotFoundError");
}

async function waitForVideo(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 1 && video.videoWidth > 0) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener("loadedmetadata", finish);
      video.removeEventListener("canplay", finish);
      resolve();
    };
    video.addEventListener("loadedmetadata", finish);
    video.addEventListener("canplay", finish);
    // iPhone a volte non emette l’evento: si prova comunque dopo un attimo.
    window.setTimeout(finish, 2500);
  });
}

export default function QrScanner({
  onDetected,
  disabled = false,
}: {
  onDetected: (value: string) => void;
  disabled?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef(0);
  const stoppedRef = useRef(true);
  const detectedRef = useRef(onDetected);
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    detectedRef.current = onDetected;
  }, [onDetected]);

  const stop = useCallback(() => {
    stoppedRef.current = true;
    window.clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stoppedRef.current = true;
      window.clearTimeout(timerRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // Se l’app va in background, iOS ferma la fotocamera: si chiude pulito.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && streamRef.current) stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [stop]);

  async function start() {
    setError("");
    setStarting(true);
    try {
      const stream = await openCamera();
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      // Attributi obbligatori su Safari iOS: senza playsinline il video va a
      // schermo intero e la scansione non parte.
      video.setAttribute("playsinline", "true");
      video.setAttribute("webkit-playsinline", "true");
      video.muted = true;
      video.srcObject = stream;

      await waitForVideo(video);
      await video.play();
      setActive(true);
      stoppedRef.current = false;

      const tick = () => {
        if (stoppedRef.current) return;
        const currentVideo = videoRef.current;
        const canvas = canvasRef.current;
        if (currentVideo && canvas && currentVideo.readyState >= 2 && currentVideo.videoWidth > 0) {
          const scale = Math.min(1, MAX_FRAME_WIDTH / currentVideo.videoWidth);
          const width = Math.max(1, Math.round(currentVideo.videoWidth * scale));
          const height = Math.max(1, Math.round(currentVideo.videoHeight * scale));
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (context) {
            context.drawImage(currentVideo, 0, 0, width, height);
            try {
              const image = context.getImageData(0, 0, width, height);
              const result = jsQR(image.data, width, height, {
                inversionAttempts: "attemptBoth",
              });
              if (result?.data) {
                stoppedRef.current = true;
                detectedRef.current(result.data);
                stop();
                return;
              }
            } catch {
              /* fotogramma non leggibile: si riprova */
            }
          }
        }
        timerRef.current = window.setTimeout(tick, SCAN_INTERVAL_MS);
      };
      tick();
    } catch (cause) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setError(cameraErrorMessage(cause));
    } finally {
      setStarting(false);
    }
  }

  return (
    <div>
      <div className="biz-scanner">
        <video ref={videoRef} muted playsInline autoPlay aria-label="Anteprima fotocamera" />
        <canvas ref={canvasRef} style={{ display: "none" }} aria-hidden />
        {active && <span className="biz-scanner-frame" aria-hidden />}
        {active && <span className="biz-scanner-hint">Inquadra il QR del passaporto</span>}
        {!active && (
          <div className="biz-scanner-empty">
            <Camera size={30} style={{ margin: "0 auto" }} />
            <span>
              Attiva la fotocamera per timbrare. Il QR contiene solo un codice, nessun dato personale.
            </span>
          </div>
        )}
      </div>

      <div className="pp-actions" style={{ marginTop: 10 }}>
        {!active ? (
          <button type="button" className="pp-btn" onClick={start} disabled={starting || disabled}>
            {starting ? <Loader2 size={16} className="animate-spin" /> : <><Camera size={16} /> Attiva fotocamera</>}
          </button>
        ) : (
          <button type="button" className="pp-btn ghost" onClick={stop}>
            <CameraOff size={16} /> Ferma fotocamera
          </button>
        )}
      </div>

      {error && <p className="pp-notice error">{error}</p>}
    </div>
  );
}
