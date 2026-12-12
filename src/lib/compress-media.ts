/**
 * Unico punto di compressione per i file caricati dalla piattaforma.
 *
 * Ogni upload (foto della home, foto del team, foto dei lab, pubblicazioni del
 * gestionale, allegati delle note) passa da `prepareUpload`. Il metodo cambia
 * in base al tipo di file:
 *
 * - immagini: ridimensionate nel browser e convertite in WebP. WebP è l'unico
 *   formato lossy che ogni browser qui sa creare; AVIF si crea solo su Chrome,
 *   quindi lo lasciamo passare senza toccarlo.
 * - video: ricodificati nel browser con MediaRecorder se sono brevi. Un video
 *   lungo richiederebbe minuti di CPU e batteria sul telefono, quindi resta
 *   com'è. Se l'originale ha audio, il compresso si accetta solo se l'audio
 *   c'è ancora; se l'originale non ha traccia audio, il compresso si accetta
 *   lo stesso, senza traccia audio.
 * - tutti gli altri file: passano senza modifiche.
 *
 * Se qualcosa non è disponibile o fallisce, torna il file originale: un
 * upload non deve mai bloccarsi perché il compressore non è disponibile.
 */

/** Uso previsto: decide dimensioni e qualità. */
export type UploadTarget = 'hero' | 'gallery' | 'portrait' | 'note';

const IMAGE_EDGE: Record<UploadTarget, number> = {
  hero: 1920,
  gallery: 1600,
  portrait: 1200,
  note: 1600,
};

const IMAGE_QUALITY: Record<UploadTarget, number> = {
  hero: 0.82,
  gallery: 0.8,
  portrait: 0.8,
  note: 0.78,
};

/** Oltre 2 minuti la ricodifica in tempo reale costa troppo: il video resta com'è. */
const MAX_VIDEO_SECONDS = 120;
const VIDEO_EDGE = 1280;
const VIDEO_BPS = 1_500_000;
const AUDIO_BPS = 96_000;
/** Sotto questa soglia il video è già leggero: ricodificarlo lo peggiora. */
const MIN_VIDEO_BYTES = 1_500_000;
/** Accettiamo il risultato solo se fa risparmiare almeno il 10%. */
const SAVING_RATIO = 0.9;
/** Picco audio sotto questo valore (-46 dBFS) vuol dire traccia muta. */
const MIN_AUDIO_PEAK = 0.005;

const VIDEO_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
];

/** Estensione coerente con il tipo prodotto dal compressore. */
export function extensionFor(blob: Blob): string {
  const type = blob.type.split(';')[0].trim().toLowerCase();
  const known: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'audio/webm': 'webm',
    'audio/mpeg': 'mp3',
  };
  return known[type] || type.split('/')[1] || 'bin';
}

function withName(blob: Blob, original: string, extension?: string): File {
  const base = original.replace(/\.[^./\\]+$/, '') || 'file';
  const name = extension ? `${base}.${extension}` : original;
  return new File([blob], name, { type: blob.type });
}

/**
 * Comprime un file prima dell'upload. Non lancia mai: in caso di problemi
 * restituisce il file originale così com'è.
 */
export async function prepareUpload(
  input: File | Blob,
  target: UploadTarget = 'gallery',
): Promise<File> {
  const name = input instanceof File ? input.name : 'file';
  try {
    const compressed = input.type.startsWith('video/')
      ? await compressVideo(input)
      : await compressImage(input, target);
    if (!compressed || compressed.size > input.size * SAVING_RATIO) {
      return withName(input, name);
    }
    return withName(compressed, name, extensionFor(compressed));
  } catch {
    return withName(input, name);
  }
}

async function compressImage(input: Blob, target: UploadTarget): Promise<Blob | null> {
  // SVG e GIF animati si rovinano: li lasciamo stare. AVIF è già più leggero
  // del WebP che sappiamo produrre.
  if (
    !input.type.startsWith('image/') ||
    ['image/svg+xml', 'image/gif', 'image/avif'].includes(input.type) ||
    typeof createImageBitmap !== 'function' ||
    typeof document === 'undefined'
  ) {
    return null;
  }

  const bitmap = await createImageBitmap(input);
  try {
    const scale = Math.min(1, IMAGE_EDGE[target] / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', IMAGE_QUALITY[target]),
    );
    return blob && blob.type === 'image/webp' ? blob : null;
  } finally {
    bitmap.close();
  }
}

/**
 * Ricodifica un video nel browser: i frame passano da un canvas e l'audio dai
 * WebAudio graph, il tutto registrato in tempo reale. Per questo vale solo per
 * i video brevi.
 */
async function compressVideo(input: Blob): Promise<Blob | null> {
  if (
    input.size < MIN_VIDEO_BYTES ||
    typeof document === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined' ||
    !('captureStream' in HTMLCanvasElement.prototype)
  ) {
    return null;
  }

  const mimeType = VIDEO_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) return null;

  const url = URL.createObjectURL(input);
  const video = document.createElement('video');
  video.src = url;
  video.playsInline = true;
  // Niente `muted`: con `muted` alcuni browser mandano silenzio anche dentro il
  // grafo WebAudio, e il video compresso uscirebbe muto. Il suono non esce
  // dalle casse perché la sorgente è agganciata solo al registratore.
  video.preload = 'auto';
  let audioContext: AudioContext | null = null;
  let recorder: MediaRecorder | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('video non leggibile'));
    });

    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_VIDEO_SECONDS) return null;

    const scale = Math.min(1, VIDEO_EDGE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round((video.videoWidth || 640) * scale));
    canvas.height = Math.max(2, Math.round((video.videoHeight || 360) * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;

    if (typeof AudioContext === 'undefined') return null;
    audioContext = new AudioContext();

    // Picco audio del file di partenza: dice se c'è audio da perdere.
    // `null` vuol dire che non si decodifica, cioè di solito un file senza
    // traccia audio: in quel caso registriamo senza audio, così il risultato
    // non porta una traccia vuota. Se poi le tracce del media element dicono
    // che l'audio c'era, `audioSurvived` rifiuta il compresso.
    const inputPeak = await audioPeak(input, audioContext);
    const expectAudio = inputPeak !== null && inputPeak >= MIN_AUDIO_PEAK;

    const stream = canvas.captureStream(30);
    if (expectAudio) {
      // L'audio del video non arriva dal canvas: lo prendiamo dai WebAudio e lo
      // aggiungiamo alla traccia.
      const source = audioContext.createMediaElementSource(video);
      const destination = audioContext.createMediaStreamDestination();
      source.connect(destination);
      destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
    } else {
      // Nessun grafo audio: zittiamo l'elemento, altrimenti l'audio (quando c'è
      // ma non si decodifica) uscirebbe dalle casse.
      video.muted = true;
    }

    const chunks: BlobPart[] = [];
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: VIDEO_BPS,
      audioBitsPerSecond: AUDIO_BPS,
    });
    const finished = new Promise<void>((resolve) => {
      recorder?.addEventListener('stop', () => resolve(), { once: true });
    });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };

    // `ended` non arriva sempre (grafo audio muto, scheda occupata, file
    // difettoso). Senza un secondo fermo l'upload resterebbe appeso per
    // sempre, quindi chiudiamo al più tardi poco dopo la durata del video.
    let drawing = true;
    let stopped = false;
    const stopRecording = () => {
      if (stopped) return;
      stopped = true;
      drawing = false;
      if (recorder?.state === 'recording') recorder.stop();
    };
    const draw = () => {
      if (!drawing) return;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      requestAnimationFrame(draw);
    };
    video.onended = stopRecording;

    recorder.start();
    watchdog = setTimeout(stopRecording, (duration + 3) * 1000);
    // Se il browser blocca la riproduzione (policy autoplay, file non
    // decodificabile) non aspettiamo: restituiamo l'originale.
    const playing = await Promise.race([
      video.play().then(() => true).catch(() => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5000)),
    ]);
    if (!playing) return null;
    draw();
    await finished;
    const blob = new Blob(chunks, { type: mimeType.split(';')[0] });
    if (blob.size === 0) return null;

    // Con audio nella sorgente il risultato si accetta solo se l'audio è
    // ancora dentro; senza traccia audio si accetta un video muto.
    return (await audioSurvived(inputPeak, video, blob, audioContext)) ? blob : null;
  } finally {
    if (watchdog) clearTimeout(watchdog);
    if (recorder?.state === 'recording') recorder.stop();
    video.pause();
    video.src = '';
    URL.revokeObjectURL(url);
    await audioContext?.close().catch(() => {});
  }
}

/**
 * Decide se il video compresso si può tenere, guardando l'audio del file di
 * partenza e quello del risultato.
 */
async function audioSurvived(
  inputPeak: number | null,
  video: HTMLVideoElement,
  blob: Blob,
  context: AudioContext,
): Promise<boolean> {
  // Traccia presente ma muta: non c'è audio da perdere.
  if (inputPeak !== null && inputPeak < MIN_AUDIO_PEAK) return true;
  const outputPeak = await audioPeak(blob, context);
  if (outputPeak !== null && outputPeak >= MIN_AUDIO_PEAK) return true;
  // L'audio di partenza non si decodifica: se il media element dice che il
  // file non ha tracce audio, il risultato muto va bene. Se non si può
  // sapere, teniamo l'originale.
  return inputPeak === null && detectAudioTracks(video) === false;
}

/** Traccia audio nel media element: `null` se il browser non lo dice. */
function detectAudioTracks(video: HTMLVideoElement): boolean | null {
  const probe = video as HTMLVideoElement & {
    audioTracks?: { length: number };
    mozHasAudio?: boolean;
    webkitAudioDecodedByteCount?: number;
  };
  if (probe.audioTracks) return probe.audioTracks.length > 0;
  if (typeof probe.mozHasAudio === 'boolean') return probe.mozHasAudio;
  if (typeof probe.webkitAudioDecodedByteCount === 'number') {
    return probe.webkitAudioDecodedByteCount > 0;
  }
  return null;
}

/**
 * Picco assoluto dell'audio decodificato: 0 = traccia muta, `null` = audio non
 * decodificabile (codec sconosciuto o file senza traccia audio).
 */
async function audioPeak(blob: Blob, context: AudioContext): Promise<number | null> {
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    let peak = 0;
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const samples = buffer.getChannelData(channel);
      for (let i = 0; i < samples.length; i += 1) {
        const value = Math.abs(samples[i]);
        if (value > peak) peak = value;
      }
    }
    return peak;
  } catch {
    return null;
  }
}
