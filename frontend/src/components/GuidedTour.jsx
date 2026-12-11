import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import TourScene from "@/components/TourScene";
import { TOURS } from "@/content/tourContent";

/* ---------- Voice: sentence by sentence, best available English voice, no cancel/speak race ---------- */
const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance !== "undefined";

function bestVoice() {
  const voices = window.speechSynthesis.getVoices() || [];
  const en = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
  const score = (v) =>
    (v.lang === "en-NG" ? 50 : v.lang === "en-GB" ? 30 : v.lang === "en-US" ? 20 : 10) +
    (/natural|neural|online|enhanced|premium/i.test(v.name) ? 40 : 0) +
    (/google/i.test(v.name) ? 15 : 0) +
    (v.localService ? 0 : 5);
  return en.sort((a, b) => score(b) - score(a))[0] || null;
}

let speakToken = 0;
function stopSpeaking() {
  speakToken += 1;
  try { if (canSpeak()) window.speechSynthesis.cancel(); } catch { /* ignore */ }
}

function speak(text) {
  if (!canSpeak()) return;
  stopSpeaking();
  const token = speakToken;
  const sentences = String(text).match(/[^.!?]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) || [text];
  const run = () => {
    if (token !== speakToken) return;
    const voice = bestVoice();
    sentences.forEach((sentence) => {
      const u = new window.SpeechSynthesisUtterance(sentence);
      if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = "en-GB";
      u.rate = 0.92;
      u.pitch = 1;
      u.volume = 1;
      window.speechSynthesis.speak(u);
    });
  };
  // Browsers drop a speak() sent in the same moment as cancel(); wait a beat, and wait for voices to load once.
  setTimeout(() => {
    if (token !== speakToken) return;
    if ((window.speechSynthesis.getVoices() || []).length) return run();
    const done = () => { window.speechSynthesis.removeEventListener("voiceschanged", done); run(); };
    window.speechSynthesis.addEventListener("voiceschanged", done);
    setTimeout(done, 600);
  }, 180);
}

/* ---------- Finding the real button a step is about ---------- */
function findTarget(selectors) {
  for (const sel of selectors || []) {
    try {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) return { el, r };
    } catch { /* bad selector: skip */ }
  }
  return null;
}

// Step-by-step tour. When a step is about a button on the screen, that button is highlighted;
// otherwise (or if it is not on this screen size) the step shows as a picture card.
export function GuidedTourModal({ role, onClose, steps: customSteps }) {
  const steps = customSteps || TOURS[role] || TOURS.customer;
  const navigate = useNavigate();
  const location = useLocation();
  const [i, setI] = useState(0);
  const [voice, setVoice] = useState(false);
  const [rect, setRect] = useState(null);
  const step = steps[i];
  const last = i === steps.length - 1;
  const nextRef = useRef(null);

  const close = useCallback((kind = "skip") => { stopSpeaking(); onClose(kind); }, [onClose]);

  // Voice follows the step, and stops when it is turned off or the tour closes.
  useEffect(() => { if (voice) speak(step.say); else stopSpeaking(); return stopSpeaking; }, [i, voice, step]);

  // Go to the right screen for the step, then find and highlight the button.
  useEffect(() => {
    let alive = true;
    let tries = 0;
    setRect(null);
    if (step.route && location.pathname !== step.route) navigate(step.route);
    const look = () => {
      if (!alive) return;
      const t = findTarget(step.target);
      if (t) {
        const r0 = t.r;
        if (r0.top < 70 || r0.bottom > window.innerHeight - 70) {
          try { t.el.scrollIntoView({ block: "center", behavior: "auto" }); } catch { /* ignore */ }
        }
        setRect(findTarget(step.target)?.r || r0);
      } else if (tries++ < 12) setTimeout(look, 150);
    };
    if (step.target) look();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);

  // Keep the highlight on the button if the page moves or resizes.
  useLayoutEffect(() => {
    if (!rect) return undefined;
    const update = () => { const t = findTarget(step.target); if (t) setRect(t.r); };
    const id = setInterval(update, 400);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { clearInterval(id); window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!rect, i]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") close("skip"); };
    window.addEventListener("keydown", onKey);
    nextRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const spot = !!rect;
  const pad = 6;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const lower = spot && rect.top + rect.height / 2 > vh / 2;
  const cardPos = spot
    ? lower ? { bottom: Math.max(8, vh - rect.top + pad + 14) } : { top: Math.min(vh - 220, rect.bottom + pad + 14) }
    : null;

  const card = (
    <div className={`bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden ${spot ? "" : ""}`}>
      <div className="flex items-center justify-between px-4 pt-3">
        <span className="text-xs text-gray-500">Step {i + 1} of {steps.length}</span>
        <div className="flex items-center gap-1">
          {canSpeak() && (
            <Button variant="ghost" size="sm" onClick={() => setVoice((v) => !v)} aria-pressed={voice} aria-label={voice ? "Turn voice off" : "Read this aloud"}>
              {voice ? <Volume2 className="h-4 w-4 text-purple-600" /> : <VolumeX className="h-4 w-4" />}
              <span className="ml-1 text-xs">{voice ? "Voice on" : "Voice off"}</span>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => close("skip")} aria-label="Close tour"><X className="h-4 w-4" /></Button>
        </div>
      </div>
      <div className="px-5 pt-1 pb-3 text-center">
        <TourScene scene={step.scene} className={`mx-auto ${spot ? "h-20" : "w-full max-h-44"}`} />
        <h2 className="text-lg font-bold mt-1">{step.title}</h2>
        <p className="text-sm text-gray-600 mt-1">{step.text}</p>
        {step.target && !spot && <p className="text-xs text-gray-400 mt-2">This button is in the menu on your phone.</p>}
      </div>
      <div className="flex items-center justify-between px-4 pb-4 gap-2">
        <div className="flex gap-1" aria-hidden="true">
          {steps.map((_, k) => <span key={k} className={`h-1.5 rounded-full ${k === i ? "w-5 bg-purple-600" : "w-1.5 bg-gray-300"}`} />)}
        </div>
        <div className="flex gap-2">
          {i > 0 ? <Button variant="outline" size="sm" onClick={() => setI(i - 1)}>Back</Button> : <Button variant="ghost" size="sm" onClick={() => close("skip")}>Skip</Button>}
          <Button ref={nextRef} size="sm" onClick={() => (last ? close("done") : setI(i + 1))}>{last ? "Done" : "Next"}</Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label="iStylist guided tour" data-testid="guided-tour">
      {spot ? (
        <>
          <div className="absolute inset-0" />
          <div
            className="absolute rounded-xl ring-4 ring-pink-400 animate-pulse pointer-events-none"
            style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: "0 0 0 9999px rgba(0,0,0,0.62)" }}
          />
          <div className="absolute left-0 right-0 flex justify-center px-3" style={cardPos}>{card}</div>
        </>
      ) : (
        <div className="absolute inset-0 bg-black/55 flex items-end sm:items-center justify-center p-3">{card}</div>
      )}
    </div>
  );
}

export default GuidedTourModal;
