import { useEffect, useRef, useState } from 'preact/hooks';
import type { SchouwStepConfig } from '../../shared/steps';
import type { FrameCheckResponse, InspectionPublicDTO } from '../../shared/types';
import { triggerStepSuccessFeedback } from '../lib/feedback';
import {
  LocalFrameAnalyzer,
  captureFrameDataUrl,
  captureHighResBlob,
} from '../lib/frameQuality';
import { BackgroundUploadQueue } from '../lib/uploadQueue';
import { SafeVideoRecorder } from '../lib/videoRecorder';

interface SchouwPageProps {
  token: string;
}

type Phase = 'loading' | 'not_found' | 'intro' | 'permission_error' | 'active' | 'uploading' | 'done';

export function SchouwPage({ token }: SchouwPageProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [inspection, setInspection] = useState<InspectionPublicDTO | null>(null);
  const [steps, setSteps] = useState<SchouwStepConfig[]>([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [feedback, setFeedback] = useState('Richt de camera rustig op het gevraagde punt.');
  const [feedbackTone, setFeedbackTone] = useState<'neutral' | 'ok' | 'warn'>('neutral');
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [isCheckingAI, setIsCheckingAI] = useState(false);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [uploadStats, setUploadStats] = useState({ pending: 0, total: 0, completed: 0, failed: 0 });
  const [permissionMessage, setPermissionMessage] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const analyzerRef = useRef<LocalFrameAnalyzer | null>(null);
  const recorderRef = useRef<SafeVideoRecorder>(new SafeVideoRecorder());
  const uploadQueueRef = useRef<BackgroundUploadQueue>(new BackgroundUploadQueue());
  const inFlightAIRef = useRef(false);
  const lastAICallRef = useRef(0);
  const advancingRef = useRef(false);

  useEffect(() => {
    const unsub = uploadQueueRef.current.subscribe(() => {
      setUploadStats(uploadQueueRef.current.getStats());
    });
    return unsub;
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/schouw/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Niet gevonden');
        return (await res.json()) as {
          inspection: InspectionPublicDTO;
          steps: SchouwStepConfig[];
        };
      })
      .then((data) => {
        if (cancelled) return;
        setInspection(data.inspection);
        setSteps(data.steps);
        setPhase(data.inspection.completedAt ? 'done' : 'intro');
      })
      .catch(() => {
        if (!cancelled) setPhase('not_found');
      });

    return () => {
      cancelled = true;
      stopCameraAndWakeLock();
    };
  }, [token]);

  function stopCameraAndWakeLock() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }

  async function startCamera() {
    setPermissionMessage('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPermissionMessage('Uw browser ondersteunt geen camera-toegang. Open deze link in Safari (iPhone) of Chrome (Android).');
      setPhase('permission_error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;

      if ('wakeLock' in navigator) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
        } catch {
          // Wake lock is optioneel
        }
      }

      if (!analyzerRef.current) {
        analyzerRef.current = new LocalFrameAnalyzer();
      }
      setPhase('active');
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Cameratoegang is geweigerd. Sta de camera toe in uw browserinstellingen en probeer opnieuw.'
          : 'Kon de camera niet starten. Sluit andere apps die de camera gebruiken en probeer opnieuw.';
      setPermissionMessage(msg);
      setPhase('permission_error');
    }
  }

  // Koppel MediaStream aan <video> element zodra active
  useEffect(() => {
    if (phase === 'active' && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [phase]);

  // Beheer video-opname bij wisselen van stap
  useEffect(() => {
    if (phase !== 'active' || steps.length === 0) return;
    const currentStep = steps[stepIndex];
    if (!currentStep) return;

    analyzerRef.current?.reset();
    setFailedAttempts(0);
    setFeedbackTone('neutral');
    setFeedback(currentStep.instruction);
    advancingRef.current = false;

    if (currentStep.captureVideo && streamRef.current) {
      const started = recorderRef.current.start(
        streamRef.current,
        currentStep.videoMaxSeconds ?? 12
      );
      setIsRecordingVideo(started);
    } else {
      setIsRecordingVideo(false);
    }
  }, [phase, stepIndex, steps]);

  // Lokale kwaliteitscheck + periodieke AI frame-check
  useEffect(() => {
    if (phase !== 'active' || steps.length === 0) return;
    const currentStep = steps[stepIndex];
    if (!currentStep) return;

    const interval = window.setInterval(async () => {
      const video = videoRef.current;
      const analyzer = analyzerRef.current;
      if (!video || !analyzer || advancingRef.current) return;

      const quality = analyzer.analyze(video);
      if (!quality.ok) {
        setFeedbackTone('warn');
        setFeedback(quality.message);
        return;
      }

      const now = Date.now();
      if (inFlightAIRef.current || now - lastAICallRef.current < 2400) {
        return;
      }

      inFlightAIRef.current = true;
      lastAICallRef.current = now;
      setIsCheckingAI(true);
      setFeedbackTone('neutral');
      setFeedback('Even vasthouden, beeld wordt gecontroleerd...');

      try {
        const imageDataUrl = captureFrameDataUrl(video, 768, 0.7);
        const res = await fetch(`/api/schouw/${encodeURIComponent(token)}/check-frame`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stepKey: currentStep.key, imageDataUrl }),
        });

        if (!res.ok) {
          throw new Error('Serverfout');
        }

        const data = (await res.json()) as FrameCheckResponse;
        if (advancingRef.current) return;

        if (data.passed) {
          setFeedbackTone('ok');
          setFeedback(data.feedback || 'Goed in beeld!');
          await completeCurrentStep(currentStep, data.observation, false);
        } else {
          setFailedAttempts((n) => n + 1);
          setFeedbackTone('warn');
          setFeedback(data.feedback);
        }
      } catch {
        if (!advancingRef.current) {
          setFailedAttempts((n) => n + 1);
          setFeedbackTone('warn');
          setFeedback('Verbinding is traag. Gebruik eventueel "Zelf vastleggen".');
        }
      } finally {
        inFlightAIRef.current = false;
        setIsCheckingAI(false);
      }
    }, 750);

    return () => clearInterval(interval);
  }, [phase, stepIndex, steps, token]);

  async function finalizeVideoIfActive() {
    if (!isRecordingVideo) return;
    setIsRecordingVideo(false);
    const recorded = await recorderRef.current.stop();
    if (!recorded) return;

    uploadQueueRef.current.enqueue(async () => {
      const form = new FormData();
      const ext = recorded.mimeType.includes('webm') ? 'webm' : 'mp4';
      form.append('video', recorded.blob, `overzicht.${ext}`);
      const res = await fetch(`/api/schouw/${encodeURIComponent(token)}/video`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) throw new Error('Video upload mislukt');
    });
  }

  async function completeCurrentStep(
    step: SchouwStepConfig,
    aiNote: string,
    manualOverride: boolean
  ) {
    if (advancingRef.current) return;
    advancingRef.current = true;
    triggerStepSuccessFeedback();

    const video = videoRef.current;
    if (video) {
      try {
        const photoBlob = await captureHighResBlob(video, 1920, 0.85);
        uploadQueueRef.current.enqueue(async () => {
          const form = new FormData();
          form.append('stepKey', step.key);
          form.append('status', 'completed');
          form.append('aiNote', aiNote);
          form.append('manualOverride', manualOverride ? '1' : '0');
          form.append('photo', photoBlob, `${step.key}.jpg`);

          const res = await fetch(`/api/schouw/${encodeURIComponent(token)}/checkpoint`, {
            method: 'POST',
            body: form,
          });
          if (!res.ok) throw new Error('Foto upload mislukt');
        });
      } catch {
        // Als foto-capture faalt, ga toch door naar afronding
      }
    }

    await finalizeVideoIfActive();
    goToNextStepOrFinish();
  }

  async function skipCurrentStep() {
    if (advancingRef.current) return;
    const currentStep = steps[stepIndex];
    if (!currentStep) return;
    advancingRef.current = true;

    uploadQueueRef.current.enqueue(async () => {
      const form = new FormData();
      form.append('stepKey', currentStep.key);
      form.append('status', 'skipped');
      form.append('manualOverride', '1');
      const res = await fetch(`/api/schouw/${encodeURIComponent(token)}/checkpoint`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) throw new Error('Overslaan mislukt');
    });

    await finalizeVideoIfActive();
    goToNextStepOrFinish();
  }

  function goToNextStepOrFinish() {
    if (stepIndex + 1 < steps.length) {
      setTimeout(() => {
        setStepIndex((i) => i + 1);
      }, 450);
    } else {
      finishInspection();
    }
  }

  async function finishInspection() {
    stopCameraAndWakeLock();
    setPhase('uploading');
    await uploadQueueRef.current.waitForAll();
    await fetch(`/api/schouw/${encodeURIComponent(token)}/complete`, {
      method: 'POST',
    }).catch(() => {});
    setPhase('done');
  }

  if (phase === 'loading') {
    return (
      <div class="container">
        <div class="card">Schouw wordt geladen...</div>
      </div>
    );
  }

  if (phase === 'not_found' || !inspection) {
    return (
      <div class="container">
        <div class="card">
          <h2 style="margin-top:0">Link niet gevonden</h2>
          <p>Deze schouwlink is ongeldig of bestaat niet meer. Neem contact op met uw hovenier voor een nieuwe link.</p>
        </div>
      </div>
    );
  }

  if (phase === 'intro') {
    return (
      <div class="container" style="max-width: 540px">
        <div class="card">
          <p style="margin:0 0 6px; color: var(--brand); font-weight:700; font-size:13px; text-transform:uppercase">
            Slimme Video-Schouw
          </p>
          <h1 style="margin:0 0 8px; font-size:22px">Welkom {inspection.customerName}</h1>
          <p style="margin:0 0 16px; color: var(--muted)">
            {inspection.address} &middot; {inspection.jobType}
          </p>

          <p style="margin:0 0 12px">
            U hoeft geen app te installeren. In <strong>{steps.length} korte stappen</strong> (~60 seconden) loopt u door de tuin. U krijgt direct op het scherm aanwijzingen wat er in beeld moet.
          </p>

          <ol style="padding-left:20px; margin:0 0 20px; color: var(--text)">
            {steps.map((s) => (
              <li key={s.key} style="margin-bottom:6px">
                <strong>{s.title}</strong>
              </li>
            ))}
          </ol>

          <button class="btn btn-primary" style="width:100%; min-height:50px; font-size:16px" onClick={startCamera}>
            Start schouw met camera
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'permission_error') {
    return (
      <div class="container" style="max-width: 540px">
        <div class="card">
          <h2 style="margin-top:0">Cameratoegang nodig</h2>
          <p>{permissionMessage}</p>
          <ul style="padding-left:20px; color: var(--muted); font-size:14px">
            <li><strong>iPhone (Safari):</strong> tik op <em>aA</em> in de adresbalk &rarr; <em>Website-instellingen</em> &rarr; <em>Camera: Sta toe</em>.</li>
            <li><strong>Android (Chrome):</strong> tik op het slotje/instellingen-icoon naast de URL &rarr; <em>Rechten</em> &rarr; <em>Camera toestaan</em>.</li>
          </ul>
          <button class="btn btn-primary" style="width:100%" onClick={startCamera}>
            Opnieuw proberen
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'uploading') {
    return (
      <div class="container" style="max-width: 540px">
        <div class="card" style="text-align:center">
          <h2 style="margin-top:0">Beelden worden verstuurd...</h2>
          <p style="color: var(--muted)">
            Sluit dit scherm nog niet. Verwerkt: {uploadStats.completed} van {uploadStats.total}.
          </p>
        </div>
      </div>
    );
  }

  if (phase === 'done') {
    return (
      <div class="container" style="max-width: 540px">
        <div class="card">
          <h2 style="margin-top:0; color: var(--ok)">Klaar! Bedankt voor de schouw</h2>
          <p>
            Alle beelden voor <strong>{inspection.address}</strong> zijn goed ontvangen. De hovenier bekijkt het dossier en neemt contact met u op voor het vervolg.
          </p>
          {uploadStats.failed > 0 && (
            <p style="color: var(--warn); font-size:14px">
              Let op: {uploadStats.failed} bestand(en) konden door zwak bereik niet worden verstuurd.
            </p>
          )}
        </div>
      </div>
    );
  }

  const currentStep = steps[stepIndex];

  return (
    <div class="schouw-shell">
      <video ref={videoRef} class="schouw-video" playsInline muted autoPlay />

      <div class="schouw-top">
        <div class="schouw-steps-bar">
          {steps.map((s, idx) => (
            <div
              key={s.key}
              class={`schouw-step-pill ${idx < stepIndex ? 'done' : idx === stepIndex ? 'active' : ''}`}
            />
          ))}
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px">
          <span style="font-size:13px; font-weight:700; color:#d1fae5">
            STAP {stepIndex + 1} VAN {steps.length}
          </span>
          {isRecordingVideo && (
            <span style="font-size:12px; font-weight:700; background:rgba(0,0,0,0.65); padding:3px 8px; border-radius:999px">
              <span class="rec-dot" />
              Overzichtsclip loopt
            </span>
          )}
        </div>

        <h1 class="schouw-title">{currentStep.title}</h1>
        <p class="schouw-instruction">{currentStep.instruction}</p>
      </div>

      <div class="schouw-bottom">
        <div class={`feedback-banner ${feedbackTone === 'ok' ? 'ok' : feedbackTone === 'warn' ? 'warn' : ''}`}>
          {isCheckingAI && <span style="opacity:0.8; margin-right:6px">[AI]</span>}
          {feedback}
        </div>

        <div class="schouw-actions">
          <button
            class="btn btn-secondary"
            style="max-width: 120px"
            onClick={skipCurrentStep}
          >
            Overslaan
          </button>
          <button
            class={`btn ${failedAttempts >= 3 ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() =>
              completeCurrentStep(
                currentStep,
                `${currentStep.title}: zelf vastgelegd door klant.`,
                true
              )
            }
          >
            Zelf vastleggen
          </button>
        </div>
      </div>
    </div>
  );
}
