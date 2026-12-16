'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FlaskConical,
  Maximize2,
  Mic,
  Minimize2,
  Square,
  Trash2,
  Trophy,
  Volume2,
} from 'lucide-react';
import {
  APPLAUSOMETRO_DURATIONS,
  APPLAUSOMETRO_RANKING_EVENT,
  APPLAUSOMETRO_RESULT_EVENT,
  APPLAUSOMETRO_STORAGE_KEY,
  calibratedDb,
  clamp,
  computeScore,
  dbToLevel,
  demoDb,
  formatDb,
  formatSeconds,
  parseRanking,
  rankingCsv,
  rankingText,
  rmsToDb,
  sortRanking,
  type ApplausometroDuration,
  type ApplausometroResult,
} from './model';

export type ApplausometroProps = {
  className?: string;
  initialResults?: ApplausometroResult[];
  persistRanking?: boolean;
  onResult?: (result: ApplausometroResult) => void;
  onRankingChange?: (results: ApplausometroResult[]) => void;
};

type SessionState = {
  name: string;
  durationMs: number;
  demo: boolean;
  offsetDb: number;
  startedAt: number;
  timerId: number;
  finished: boolean;
  count: number;
  sumLevel: number;
  peakLevel: number;
  sumDb: number;
  peakDb: number;
  history: number[];
  stream: MediaStream | null;
  audioCtx: AudioContext | null;
  analyser: AnalyserNode | null;
  buffer: Uint8Array<ArrayBuffer> | null;
};

const GRAPH_WIDTH = 400;
const GRAPH_HEIGHT = 120;
const GRAPH_MAX_POINTS = 180;
const GAUGE_CX = 160;
const GAUGE_CY = 152;
const GAUGE_R = 126;
const GAUGE_MAJOR_LABELS = [0, 25, 50, 75, 100];
const GAUGE_TICKS = Array.from({ length: 21 }, (_, index) => index * 5);

function polar(radius: number, value: number) {
  const angle = Math.PI + (clamp(value, 0, 100) / 100) * Math.PI;
  return {
    x: GAUGE_CX + radius * Math.cos(angle),
    y: GAUGE_CY + radius * Math.sin(angle),
  };
}

const GAUGE_ARC = `M ${GAUGE_CX - GAUGE_R} ${GAUGE_CY} A ${GAUGE_R} ${GAUGE_R} 0 0 1 ${GAUGE_CX + GAUGE_R} ${GAUGE_CY}`;

export default function Applausometro({
  className = '',
  initialResults,
  persistRanking = true,
  onResult,
  onRankingChange,
}: ApplausometroProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const sessionRef = useRef<SessionState | null>(null);
  const resultsRef = useRef<ApplausometroResult[]>(initialResults ?? []);

  const [name, setName] = useState('');
  const [duration, setDuration] = useState<ApplausometroDuration>(10);
  const [offsetDb, setOffsetDb] = useState(0);
  const [demoMode, setDemoMode] = useState(false);
  const [running, setRunning] = useState(false);
  const [sessionName, setSessionName] = useState('');
  const [remainingMs, setRemainingMs] = useState(0);
  const [liveLevel, setLiveLevel] = useState(0);
  const [livePeakLevel, setLivePeakLevel] = useState(0);
  const [liveDb, setLiveDb] = useState<number | null>(null);
  const [livePeakDb, setLivePeakDb] = useState<number | null>(null);
  const [liveAvgDb, setLiveAvgDb] = useState<number | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [lastResult, setLastResult] = useState<ApplausometroResult | null>(null);
  const [results, setResults] = useState<ApplausometroResult[]>(initialResults ?? []);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!persistRanking || initialResults !== undefined) return;
    // La classifica è locale: si legge dopo il mount per evitare differenze di idratazione.
    const stored = parseRanking(window.localStorage.getItem(APPLAUSOMETRO_STORAGE_KEY));
    if (stored.length > 0) {
      resultsRef.current = stored;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Lettura una volta sola da localStorage dopo il mount.
      setResults(stored);
    }
  }, [initialResults, persistRanking]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(
    () => () => {
      const session = sessionRef.current;
      if (!session) return;
      session.finished = true;
      if (session.timerId) window.clearInterval(session.timerId);
      if (session.audioCtx) void session.audioCtx.close().catch(() => {});
      if (session.stream) session.stream.getTracks().forEach((track) => track.stop());
      sessionRef.current = null;
    },
    [],
  );

  const commitRanking = useCallback(
    (next: ApplausometroResult[]) => {
      const sorted = sortRanking(next);
      resultsRef.current = sorted;
      setResults(sorted);
      if (persistRanking) {
        try {
          window.localStorage.setItem(APPLAUSOMETRO_STORAGE_KEY, JSON.stringify(sorted));
        } catch {
          /* Spazio o localStorage non disponibili: la classifica resta in pagina. */
        }
      }
      window.dispatchEvent(new CustomEvent(APPLAUSOMETRO_RANKING_EVENT, { detail: sorted }));
      onRankingChange?.(sorted);
    },
    [onRankingChange, persistRanking],
  );

  const stopSessionMedia = useCallback((session: SessionState) => {
    if (session.timerId) {
      window.clearInterval(session.timerId);
      session.timerId = 0;
    }
    if (session.audioCtx) {
      void session.audioCtx.close().catch(() => {});
      session.audioCtx = null;
    }
    if (session.stream) {
      session.stream.getTracks().forEach((track) => track.stop());
      session.stream = null;
    }
    session.analyser = null;
    session.buffer = null;
  }, []);

  const finishSession = useCallback(
    (session: SessionState, reason: 'timer' | 'manual') => {
      if (session.finished) return;
      session.finished = true;
      stopSessionMedia(session);
      if (sessionRef.current === session) sessionRef.current = null;
      setRunning(false);
      setRemainingMs(0);

      const measuredMs = Math.min(session.durationMs, performance.now() - session.startedAt);
      if (session.count === 0) {
        setError(
          reason === 'manual'
            ? 'Sessione interrotta prima di registrare un campione.'
            : 'Nessun campione audio registrato: controlla il microfono e riprova.',
        );
        return;
      }

      const averageLevel = session.sumLevel / session.count;
      const peakLevel = session.peakLevel;
      const averageDb = session.sumDb / session.count;
      const peakDb = session.peakDb;
      const result: ApplausometroResult = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        name: session.name,
        score: computeScore(averageLevel, peakLevel),
        averageLevel,
        peakLevel,
        averageDb,
        peakDb,
        durationSec: session.durationMs / 1000,
        measuredSec: measuredMs / 1000,
        demo: session.demo,
        createdAt: new Date().toISOString(),
      };

      setLivePeakDb(peakDb);
      setLiveAvgDb(averageDb);
      setLastResult(result);
      const next = sortRanking([...resultsRef.current, result]);
      commitRanking(next);
      window.dispatchEvent(new CustomEvent(APPLAUSOMETRO_RESULT_EVENT, { detail: result }));
      onResult?.(result);
    },
    [commitRanking, onResult, stopSessionMedia],
  );

  const startSession = useCallback(async () => {
    if (sessionRef.current) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Inserisci il nome del concorrente.');
      return;
    }

    setError(null);
    setNotice(null);
    setLastResult(null);
    setLiveLevel(0);
    setLivePeakLevel(0);
    setLiveDb(null);
    setLivePeakDb(null);
    setLiveAvgDb(null);
    setHistory([]);
    const durationMs = duration * 1000;
    setRemainingMs(durationMs);
    setSessionName(trimmedName);

    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let buffer: Uint8Array<ArrayBuffer> | null = null;

    if (!demoMode) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setError(
          'Microfono non disponibile in questo browser. Serve HTTPS o localhost con un browser aggiornato. Puoi usare la modalità demo.',
        );
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            autoGainControl: false,
            echoCancellation: false,
            noiseSuppression: false,
            channelCount: 1,
          },
        });
      } catch (err) {
        const errorName = err instanceof DOMException ? err.name : '';
        if (errorName === 'NotAllowedError' || errorName === 'SecurityError') {
          setError(
            'Permesso microfono negato. Consenti l’accesso al microfono dalle impostazioni del browser e riprova.',
          );
        } else if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError') {
          setError('Nessun microfono trovato. Collega un microfono o attiva la modalità demo.');
        } else if (errorName === 'NotReadableError' || errorName === 'TrackStartError') {
          setError(
            'Il microfono è occupato da un’altra app o non è leggibile. Chiudila e riprova.',
          );
        } else {
          setError(
            'Non è stato possibile attivare il microfono. Controlla i permessi del browser e riprova.',
          );
        }
        return;
      }

      try {
        const AudioCtor = window.AudioContext;
        if (!AudioCtor) throw new Error('AudioContext non disponibile');
        audioCtx = new AudioCtor();
        await audioCtx.resume().catch(() => {});
        const source = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.2;
        source.connect(analyser);
        buffer = new Uint8Array(analyser.fftSize);
      } catch {
        stream.getTracks().forEach((track) => track.stop());
        if (audioCtx) void audioCtx.close().catch(() => {});
        setError(
          'Elaborazione audio non disponibile in questo browser. Prova con un browser aggiornato o usa la modalità demo.',
        );
        return;
      }
    }

    const session: SessionState = {
      name: trimmedName,
      durationMs,
      demo: demoMode,
      offsetDb,
      startedAt: performance.now(),
      timerId: 0,
      finished: false,
      count: 0,
      sumLevel: 0,
      peakLevel: 0,
      sumDb: 0,
      peakDb: -100,
      history: [],
      stream,
      audioCtx,
      analyser,
      buffer,
    };
    sessionRef.current = session;
    setRunning(true);

    const tick = () => {
      if (session.finished) return;
      const elapsedMs = performance.now() - session.startedAt;
      const remaining = Math.max(0, session.durationMs - elapsedMs);

      let rawDb = -100;
      if (session.demo) {
        rawDb = demoDb(elapsedMs / 1000, session.durationMs / 1000);
      } else if (session.analyser && session.buffer) {
        session.analyser.getByteTimeDomainData(session.buffer);
        let sumSquares = 0;
        for (let index = 0; index < session.buffer.length; index += 1) {
          const value = (session.buffer[index] - 128) / 128;
          sumSquares += value * value;
        }
        rawDb = rmsToDb(Math.sqrt(sumSquares / session.buffer.length));
      }

      const level = dbToLevel(rawDb, session.offsetDb);
      const shownDb = calibratedDb(rawDb, session.offsetDb);
      session.count += 1;
      session.sumLevel += level;
      session.peakLevel = Math.max(session.peakLevel, level);
      session.sumDb += shownDb;
      session.peakDb = Math.max(session.peakDb, shownDb);
      session.history.push(level);
      if (session.history.length > GRAPH_MAX_POINTS) session.history.shift();

      setLiveLevel(Math.round(level * 100));
      setLivePeakLevel(Math.round(session.peakLevel * 100));
      setLiveDb(shownDb);
      setLivePeakDb(session.peakDb);
      setLiveAvgDb(session.sumDb / session.count);
      setHistory([...session.history]);
      setRemainingMs(remaining);

      if (remaining <= 0) finishSession(session, 'timer');
    };

    session.timerId = window.setInterval(tick, 50);
    tick();
  }, [demoMode, duration, finishSession, name, offsetDb]);

  const stopSession = useCallback(() => {
    const session = sessionRef.current;
    if (session) finishSession(session, 'manual');
  }, [finishSession]);

  const toggleFullscreen = useCallback(async () => {
    const root = rootRef.current;
    if (!root) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (root.requestFullscreen) {
        await root.requestFullscreen();
      } else {
        setError('Schermo intero non disponibile in questo browser.');
      }
    } catch {
      setError('Schermo intero non disponibile in questo browser.');
    }
  }, []);

  const copyResults = useCallback(async () => {
    if (results.length === 0) return;
    try {
      await navigator.clipboard.writeText(rankingText(results));
      setNotice('Risultati copiati negli appunti.');
      setError(null);
    } catch {
      setError('Copia non riuscita: seleziona i risultati e copiali a mano.');
    }
  }, [results]);

  const exportCsv = useCallback(() => {
    if (results.length === 0) return;
    const blob = new Blob([`\uFEFF${rankingCsv(results)}`], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'applausometro_classifica.csv';
    link.click();
    URL.revokeObjectURL(url);
  }, [results]);

  const clearRanking = useCallback(() => {
    if (results.length === 0) return;
    if (!window.confirm('Svuotare la classifica locale dell’Applausometro?')) return;
    commitRanking([]);
    setLastResult(null);
    setNotice('Classifica svuotata.');
  }, [commitRanking, results.length]);

  const graphPoints = useMemo(() => {
    if (history.length === 0) return '';
    const step = GRAPH_WIDTH / (GRAPH_MAX_POINTS - 1);
    return history
      .map((value, index) => {
        const x = index * step;
        const y = GRAPH_HEIGHT - 8 - clamp(value, 0, 1) * (GRAPH_HEIGHT - 16);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [history]);

  const graphAreaPoints = useMemo(() => {
    if (!graphPoints || history.length === 0) return '';
    const lastX = (history.length - 1) * (GRAPH_WIDTH / (GRAPH_MAX_POINTS - 1));
    return `0,${GRAPH_HEIGHT} ${graphPoints} ${lastX.toFixed(1)},${GRAPH_HEIGHT}`;
  }, [graphPoints, history.length]);

  const progressPercent = running
    ? clamp(100 - (remainingMs / Math.max(1, duration * 1000)) * 100, 0, 100)
    : 0;
  const needlePoint = polar(104, liveLevel);
  const peakMarker = livePeakLevel > 0 ? polar(140, livePeakLevel) : null;
  const peakMarkerInner = livePeakLevel > 0 ? polar(129, livePeakLevel) : null;
  const peakDot = livePeakLevel > 0 ? polar(147, livePeakLevel) : null;

  return (
    <section
      ref={rootRef}
      className={`applausometro-root${className ? ` ${className}` : ''}`}
      aria-label="Applausometro"
    >
      <div className="applausometro-toolbar">
        <p className="applausometro-toolbar-title">
          <Volume2 size={16} aria-hidden />
          Regia applausometro
          <span
            className={`applausometro-pill${
              demoMode ? ' applausometro-pill--demo' : ''
            }`}
          >
            {demoMode ? 'Demo senza microfono' : 'Microfono'}
          </span>
          {running && <span className="applausometro-pill applausometro-pill--live">In corso</span>}
        </p>
        <div className="applausometro-toolbar-actions">
          <button
            type="button"
            className="applausometro-btn applausometro-btn--small"
            onClick={() => void toggleFullscreen()}
          >
            {isFullscreen ? (
              <Minimize2 size={15} aria-hidden />
            ) : (
              <Maximize2 size={15} aria-hidden />
            )}
            {isFullscreen ? 'Esci da schermo intero' : 'Schermo intero'}
          </button>
        </div>
      </div>

      {error && (
        <p className="applausometro-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="applausometro-notice" role="status">
          {notice}
        </p>
      )}

      <div className="applausometro-layout">
        <div className="applausometro-stage">
          <div>
            <div className="applausometro-session-bar">
              <span className="applausometro-session-name">
                {running
                  ? sessionName
                  : lastResult
                    ? `Ultima sessione: ${lastResult.name} · ${lastResult.score}/100`
                    : 'Nessuna sessione attiva'}
              </span>
              <span className="applausometro-countdown">
                {running ? `${formatSeconds(remainingMs)} s` : `${duration} s`}
              </span>
            </div>
            <div className="applausometro-progress" aria-hidden>
              <span style={{ width: `${progressPercent}%` }} />
            </div>
          </div>

          <div className="applausometro-gauge-wrap">
            <svg
              className="applausometro-gauge"
              viewBox="0 0 320 240"
              role="img"
              aria-label={`Livello attuale ${liveLevel} su 100, picco ${livePeakLevel} su 100`}
            >
              <defs>
                <linearGradient id="applausometro-gauge-gradient" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#ff914d" />
                  <stop offset="65%" stopColor="#ffb347" />
                  <stop offset="100%" stopColor="#ffd166" />
                </linearGradient>
              </defs>
              <path d={GAUGE_ARC} className="applausometro-gauge-track" />
              {liveLevel > 0 && (
                <path
                  d={GAUGE_ARC}
                  pathLength={100}
                  className="applausometro-gauge-value-arc"
                  strokeDasharray={`${clamp(liveLevel, 0, 100)} 100`}
                />
              )}
              {GAUGE_TICKS.map((tick) => {
                const major = tick % 25 === 0;
                const outer = polar(112, tick);
                const inner = polar(major ? 103 : 107, tick);
                return (
                  <line
                    key={tick}
                    x1={outer.x}
                    y1={outer.y}
                    x2={inner.x}
                    y2={inner.y}
                    className={`applausometro-gauge-tick${
                      major ? ' applausometro-gauge-tick--major' : ''
                    }`}
                  />
                );
              })}
              {GAUGE_MAJOR_LABELS.map((label) => {
                const point = polar(88, label);
                return (
                  <text
                    key={label}
                    x={point.x}
                    y={point.y}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className="applausometro-gauge-tick-label"
                  >
                    {label}
                  </text>
                );
              })}
              {peakMarker && peakMarkerInner && peakDot && (
                <>
                  <line
                    x1={peakMarkerInner.x}
                    y1={peakMarkerInner.y}
                    x2={peakMarker.x}
                    y2={peakMarker.y}
                    className="applausometro-gauge-peak"
                  />
                  <circle cx={peakDot.x} cy={peakDot.y} r={2.4} fill="#ffd166" />
                </>
              )}
              <line
                x1={GAUGE_CX}
                y1={GAUGE_CY}
                x2={needlePoint.x}
                y2={needlePoint.y}
                className="applausometro-gauge-needle"
              />
              <circle cx={GAUGE_CX} cy={GAUGE_CY} r={8} className="applausometro-gauge-hub" />
              <text x="160" y="206" textAnchor="middle" className="applausometro-gauge-value">
                {liveLevel}
              </text>
              <text
                x="160"
                y="226"
                textAnchor="middle"
                letterSpacing="1.6"
                className="applausometro-gauge-caption"
              >
                LIVELLO 0-100
              </text>
            </svg>
          </div>

          <div className="applausometro-readouts">
            <div className="applausometro-readout">
              <span className="applausometro-readout-label">Istantaneo</span>
              <span className="applausometro-readout-value">{formatDb(liveDb)}</span>
            </div>
            <div className="applausometro-readout applausometro-readout--peak">
              <span className="applausometro-readout-label">Picco</span>
              <span className="applausometro-readout-value">{formatDb(livePeakDb)}</span>
            </div>
            <div className="applausometro-readout">
              <span className="applausometro-readout-label">Media</span>
              <span className="applausometro-readout-value">{formatDb(liveAvgDb)}</span>
            </div>
          </div>

          <div>
            <div className="applausometro-graph-head">
              <h3 className="applausometro-graph-title">Andamento</h3>
              <span className="applausometro-graph-hint">
                {history.length > 0 ? `${history.length} campioni` : 'Il grafico parte con la sessione'}
              </span>
            </div>
            <svg
              className="applausometro-graph"
              viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
              role="img"
              aria-label="Grafico dell’andamento dell’applausometro"
            >
              <line x1="0" y1="30" x2="400" y2="30" className="applausometro-graph-grid" />
              <line x1="0" y1="60" x2="400" y2="60" className="applausometro-graph-grid" />
              <line x1="0" y1="90" x2="400" y2="90" className="applausometro-graph-grid" />
              {history.length === 0 ? (
                <text x="200" y="65" textAnchor="middle" className="applausometro-graph-empty">
                  Avvia una sessione per vedere l’andamento
                </text>
              ) : (
                <>
                  <polygon points={graphAreaPoints} className="applausometro-graph-area" />
                  <polyline points={graphPoints} className="applausometro-graph-line" />
                </>
              )}
            </svg>
          </div>
        </div>

        <div className="applausometro-side">
          <div className="applausometro-panel">
            <h2 className="applausometro-panel-title">
              <Mic size={15} aria-hidden /> Sessione
            </h2>

            <label className="applausometro-field">
              <span className="applausometro-field-label">Concorrente</span>
              <input
                className="applausometro-input"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Nome del concorrente"
                maxLength={60}
                disabled={running}
                autoComplete="off"
              />
            </label>

            <div className="applausometro-field">
              <span className="applausometro-field-label">
                Durata <span>{duration} secondi</span>
              </span>
              <div
                className="applausometro-durations"
                role="group"
                aria-label="Durata della sessione"
              >
                {APPLAUSOMETRO_DURATIONS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="applausometro-duration"
                    aria-pressed={duration === value}
                    disabled={running}
                    onClick={() => setDuration(value)}
                  >
                    {value} s
                  </button>
                ))}
              </div>
            </div>

            <label className="applausometro-switch">
              <span className="applausometro-switch-text">
                Modalità demo
                <small>Simula gli applausi senza usare il microfono.</small>
              </span>
              <input
                type="checkbox"
                checked={demoMode}
                onChange={(event) => setDemoMode(event.target.checked)}
                disabled={running}
              />
            </label>

            <div className="applausometro-calibration">
              <label className="applausometro-field">
                <span className="applausometro-field-label">
                  Calibrazione offset dB
                  <span className="applausometro-calibration-value">
                    {offsetDb > 0 ? '+' : ''}
                    {offsetDb} dB
                  </span>
                </span>
                <input
                  className="applausometro-range"
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={offsetDb}
                  onChange={(event) => setOffsetDb(Number(event.target.value))}
                  disabled={running}
                />
              </label>
              <p className="applausometro-field-hint">
                Alza o abbassa la scala in base al rumore di fondo. La calibrazione resta fissa per
                tutta la sessione.
              </p>
            </div>

            <div className="applausometro-actions">
              <button
                type="button"
                className="applausometro-btn applausometro-btn--primary"
                onClick={() => void startSession()}
                disabled={running || !name.trim()}
              >
                {demoMode ? (
                  <FlaskConical size={16} aria-hidden />
                ) : (
                  <Mic size={16} aria-hidden />
                )}
                Avvia sessione
              </button>
              <button
                type="button"
                className="applausometro-btn applausometro-btn--danger"
                onClick={stopSession}
                disabled={!running}
              >
                <Square size={15} aria-hidden /> Ferma
              </button>
            </div>
          </div>

          <div className="applausometro-panel">
            <div className="applausometro-ranking-head">
              <h2 className="applausometro-panel-title">
                <Trophy size={15} aria-hidden /> Classifica
              </h2>
              {results[0] && (
                <span className="applausometro-record">
                  <Trophy size={12} aria-hidden /> Record {results[0].score}
                </span>
              )}
            </div>

            <div className="applausometro-ranking-actions">
              <button
                type="button"
                className="applausometro-btn applausometro-btn--small"
                onClick={() => void copyResults()}
                disabled={results.length === 0}
              >
                <Copy size={14} aria-hidden /> Copia risultati
              </button>
              <button
                type="button"
                className="applausometro-btn applausometro-btn--small"
                onClick={exportCsv}
                disabled={results.length === 0}
              >
                <Download size={14} aria-hidden /> Esporta CSV
              </button>
              {results.length > 0 && (
                <button
                  type="button"
                  className="applausometro-btn applausometro-btn--small applausometro-btn--danger"
                  onClick={clearRanking}
                  aria-label="Svuota classifica"
                  title="Svuota classifica"
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              )}
            </div>

            {results.length === 0 ? (
              <p className="applausometro-empty">
                Ancora nessun risultato. Avvia una sessione per aprire la classifica.
              </p>
            ) : (
              <ol className="applausometro-ranking">
                {results.map((result, index) => {
                  const isRecord = index === 0;
                  const measured =
                    result.measuredSec >= result.durationSec - 0.1
                      ? `${result.durationSec} s`
                      : `${result.measuredSec.toFixed(1)}/${result.durationSec} s`;
                  return (
                    <li
                      key={result.id}
                      className={`applausometro-ranking-item${
                        isRecord ? ' applausometro-ranking-item--record' : ''
                      }`}
                    >
                      <span className="applausometro-rank">{index + 1}</span>
                      <span className="applausometro-ranking-main">
                        <span className="applausometro-ranking-name">{result.name}</span>
                        <span className="applausometro-ranking-meta">
                          {isRecord ? 'Record · ' : ''}
                          {measured} · {result.demo ? 'demo' : 'microfono'} · media{' '}
                          {formatDb(result.averageDb)} · picco {formatDb(result.peakDb)}
                        </span>
                      </span>
                      <span className="applausometro-ranking-score">
                        <strong>{result.score}</strong>
                        <span>punti</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}

            <p className="applausometro-footnote">
              La classifica resta su questo dispositivo. Esporta il CSV per conservarla o
              condividerla.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
