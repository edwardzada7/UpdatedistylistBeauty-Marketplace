import { providerTourRole } from "@/content/tourContent";
import React from "react";
import { useNavigate } from "react-router-dom";
import { startTour } from "@/components/tourBus";
import { useAuth } from "@/contexts/AuthContext";
import { BookOpen, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

// Always-visible way to replay the tour or open the how-to guide.
export default function LearnCard({ isProvider, compact = false }) {
  const navigate = useNavigate();
  const { providerData } = useAuth();
  return (
    <>
      <div className={`rounded-xl border border-purple-100 bg-purple-50 ${compact ? "p-3" : "p-4"} flex flex-col sm:flex-row sm:items-center gap-3`} data-testid="learn-card">
        <div className="flex-1">
          <p className="font-semibold text-purple-900">New to iStylist?</p>
          <p className="text-sm text-purple-800">Take the guided tour with pictures and voice, or read how to use each part of the app.</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => startTour(isProvider ? providerTourRole(providerData) : "customer")} data-testid="learn-tour"><PlayCircle className="h-4 w-4 mr-1" />App tour</Button>
          <Button size="sm" variant="outline" onClick={() => navigate("/help")} data-testid="learn-howto"><BookOpen className="h-4 w-4 mr-1" />How to use iStylist</Button>
        </div>
      </div>
    </>
  );
}
