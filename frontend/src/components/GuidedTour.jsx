import React, { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import TourScene from "@/components/TourScene";
import { TOURS, tourSeenKey } from "@/content/tourContent";

const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance !== "undefined";

function speak(text) {
  if (!canSpeak()) return;
  try {
    window.speechSynthesis.cancel();
    const u = new window.SpeechSynthesisUtterance(text);
    u.lang = "en-NG";
    u.rate = 0.95;
    const voices = window.speechSynthesis.getVoices();
    const v = voices.find((x) => x.lang === "en-NG") || voices.find((x) => x.lang && x.lang.startsWith("en"));
    if (v) u.voice = v;
    window.speechSynthesis.speak(u);
  } catch { /* speech is optional */ }
}

// Step-by-step tour with pictures and optional spoken narration (off until the person taps the speaker).
export function GuidedTourModal({ role, onClose }) {
  const steps = TOURS[role] || TOURS.customer;
  const [i, setI] = useState(0);
  const [voice, setVoice] = useState(false);
  const step = steps[i];
  const last = i === steps.length - 1;
  const btnRef = useRef(null);

  const stop = () => { try { if (canSpeak()) window.speechSynthesis.cancel(); } catch { /* ignore */ } };
  const close = useCallback(() => { stop(); try { localStorage.setItem(tourSeenKey(role), "1"); } catch { /* ignore */ } onClose(); }, [role, onClose]);

  useEffect(() => { if (voice) speak(step.say); else stop(); return stop; }, [i, voice, step]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    btnRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-end sm:items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="iStylist guided tour" data-testid="guided-tour">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 pt-3">
          <span className="text-xs text-gray-500">Step {i + 1} of {steps.length}</span>
          <div className="flex items-center gap-1">
            {canSpeak() && (
              <Button variant="ghost" size="sm" onClick={() => setVoice((v) => !v)} aria-pressed={voice} aria-label={voice ? "Turn voice off" : "Read this aloud"}>
                {voice ? <Volume2 className="h-4 w-4 text-purple-600" /> : <VolumeX className="h-4 w-4" />}
                <span className="ml-1 text-xs">{voice ? "Voice on" : "Voice off"}</span>
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={close} aria-label="Close tour"><X className="h-4 w-4" /></Button>
          </div>
        </div>
        <div className="px-6 pt-2 pb-4 text-center">
          <TourScene scene={step.scene} className="w-full max-h-44 mx-auto" />
          <h2 className="text-lg font-bold mt-2">{step.title}</h2>
          <p className="text-sm text-gray-600 mt-1">{step.text}</p>
        </div>
        <div className="flex items-center justify-between px-4 pb-4 gap-2">
          <div className="flex gap-1" aria-hidden="true">
            {steps.map((_, k) => <span key={k} className={`h-1.5 rounded-full ${k === i ? "w-5 bg-purple-600" : "w-1.5 bg-gray-300"}`} />)}
          </div>
          <div className="flex gap-2">
            {i > 0 ? <Button variant="outline" size="sm" onClick={() => setI(i - 1)}>Back</Button> : <Button variant="ghost" size="sm" onClick={close}>Skip</Button>}
            <Button ref={btnRef} size="sm" onClick={() => (last ? close() : setI(i + 1))}>{last ? "Done" : "Next"}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Offers the tour once to a new person (Skip remembers the choice) and opens it again on request.
export default function TourLauncher({ role }) {
  const [open, setOpen] = useState(false);
  const [offer, setOffer] = useState(false);

  useEffect(() => {
    let seen = true;
    try { seen = localStorage.getItem(tourSeenKey(role)) === "1"; } catch { seen = true; }
    if (!seen) { const t = setTimeout(() => setOffer(true), 1200); return () => clearTimeout(t); }
  }, [role]);
  useEffect(() => {
    const h = (e) => { if (!e.detail?.role || e.detail.role === role) { setOffer(false); setOpen(true); } };
    window.addEventListener("istylist:tour", h);
    return () => window.removeEventListener("istylist:tour", h);
  }, [role]);

  const dismiss = () => { setOffer(false); try { localStorage.setItem(tourSeenKey(role), "1"); } catch { /* ignore */ } };
  return (
    <>
      {offer && !open && (
        <div className="fixed bottom-20 left-3 right-3 sm:left-auto sm:right-4 sm:w-80 z-[90] bg-white border rounded-xl shadow-lg p-3" data-testid="tour-offer">
          <p className="font-semibold text-sm">New here? Take a 1-minute tour</p>
          <p className="text-xs text-gray-500">Pictures and optional voice show you around.</p>
          <div className="flex gap-2 mt-2 justify-end">
            <Button variant="ghost" size="sm" onClick={dismiss}>Skip</Button>
            <Button size="sm" onClick={() => { setOffer(false); setOpen(true); }}>Start tour</Button>
          </div>
        </div>
      )}
      {open && <GuidedTourModal role={role} onClose={() => setOpen(false)} />}
    </>
  );
}

export const startTour = (role) => window.dispatchEvent(new CustomEvent("istylist:tour", { detail: { role } }));
