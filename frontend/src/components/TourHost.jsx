import { providerTourRole } from "@/content/tourContent";
import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BookOpen, Compass, HelpCircle, PlayCircle, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { GuidedTourModal } from "@/components/GuidedTour";
import { guideForPath } from "@/content/screenGuides";
import { onTourEvent, startTour } from "@/components/tourBus";

// Lives at the top of the app (not inside one page), so the tour keeps running while it moves between pages.
// Also shows the "?" help button on every main page.
export default function TourHost() {
  const { userData, isProvider, providerData } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [run, setRun] = useState(null); // { kind: "tour" | "guide", role, steps? }
  const [menu, setMenu] = useState(false);
  const isCreator = !!isProvider && providerData?.provider_type === "creator";
  const guide = useMemo(() => guideForPath(pathname, !!isProvider, isCreator), [pathname, isProvider, isCreator]);
  const home = isProvider ? "/provider/dashboard" : "/user/home";
  const isHome = pathname === home || pathname === "/home" || pathname === "/dashboard";
  const role = isProvider ? providerTourRole(providerData) : "customer";

  // A page guide belongs to the page it was opened on: leaving the page closes it, so it never shows the wrong page's steps
  useEffect(() => {
    setMenu(false);
    setRun((r) => (r && r.kind === "guide" ? null : r));
  }, [pathname]);

  useEffect(() => onTourEvent((e) => {
    if (e.kind === "tour") {
      setMenu(false);
      if (window.location.pathname !== home) navigate(home);
      setTimeout(() => setRun({ kind: "tour", role: e.role || role }), 400);
    }
  }), [navigate, home, role]);

  if (!userData) return null;
  const hidden = !guide && !isHome;

  return (
    <>
      {!hidden && !run && (
        <button
          type="button"
          onClick={() => setMenu((m) => !m)}
          aria-label="Help and app tour"
          data-testid="help-fab"
          className="fixed right-4 bottom-20 md:bottom-6 z-40 h-12 w-12 rounded-full bg-pink-600 text-white shadow-lg flex items-center justify-center hover:bg-pink-700"
        >
          {menu ? <X className="h-6 w-6" /> : <HelpCircle className="h-6 w-6" />}
        </button>
      )}
      {menu && !run && (
        <div className="fixed right-4 bottom-36 md:bottom-[5.5rem] z-40 w-72 rounded-2xl bg-white shadow-xl border p-2" data-testid="help-menu">
          {guide && (
            <button type="button" className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-gray-50 text-left" onClick={() => { setMenu(false); setRun({ kind: "guide", role, steps: guide.steps }); }}>
              <Compass className="h-5 w-5 text-pink-600" /><span><b className="block text-sm">Guide for this page</b><span className="text-xs text-gray-500">{guide.name}</span></span>
            </button>
          )}
          <button type="button" className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-gray-50 text-left" onClick={() => startTour(role)}>
            <PlayCircle className="h-5 w-5 text-pink-600" /><span><b className="block text-sm">App tour</b><span className="text-xs text-gray-500">A walk through the whole app</span></span>
          </button>
          <button type="button" className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-gray-50 text-left" onClick={() => { setMenu(false); navigate("/help"); }}>
            <BookOpen className="h-5 w-5 text-pink-600" /><span><b className="block text-sm">How to use iStylist</b><span className="text-xs text-gray-500">Step by step help</span></span>
          </button>
        </div>
      )}
      {run && <GuidedTourModal role={run.role} steps={run.steps} onClose={() => setRun(null)} />}
    </>
  );
}
