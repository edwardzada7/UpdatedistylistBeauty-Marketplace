import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Circle, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import LevelBadge from "@/components/LevelBadge";
import { growthAPI } from "@/services/api";

const Bar = ({ pct }) => (
  <div className="h-2.5 w-full rounded-full bg-gray-200 overflow-hidden">
    <div className="h-full rounded-full bg-gradient-to-r from-purple-500 to-pink-500 transition-all" style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
  </div>
);

const fmt = (v) => (typeof v === "number" && !Number.isInteger(v) ? v.toFixed(1) : v);

export default function ProviderGrowthScreen() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    growthAPI.me().then((r) => setData(r.data)).catch((e) => setError(e?.response?.data?.detail || "Could not load your growth page"));
  }, []);

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      <div className="bg-white border-b px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-lg font-bold">My Growth</h1>
      </div>
      <div className="max-w-2xl mx-auto p-4 space-y-4">
        {error && <p className="text-center text-red-600 py-10">{error}</p>}
        {!data && !error && <Loader2 className="h-6 w-6 animate-spin mx-auto mt-10" />}
        {data && (() => {
          const { growth, level_info, next_info, stats, profile, achievements, levels, warning } = data;
          const earned = achievements.filter((a) => a.earned).length;
          return (
            <>
              {warning && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="growth-warning">{warning}</div>}

              <Card data-testid="growth-level-card">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-gray-500">Your level</p>
                      <p className="text-xl font-bold">{level_info ? `${level_info.emoji} ${level_info.name}` : "Getting started"}</p>
                    </div>
                    {level_info && <LevelBadge level={level_info.key} size="md" />}
                  </div>
                  {next_info ? (
                    <>
                      <p className="text-sm font-medium">You're {growth.progress_pct}% of the way to {next_info.emoji} {next_info.name}</p>
                      <Bar pct={growth.progress_pct} />
                      <div className="space-y-2 pt-1">
                        {growth.requirements.map((r) => (
                          <div key={r.key} className="flex items-center justify-between text-sm">
                            <span className="flex items-center gap-2">{r.met ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <Circle className="h-4 w-4 text-gray-300" />}{r.label}</span>
                            <span className={r.met ? "text-green-700 font-medium" : "text-gray-600"}>{r.op === "<=" ? "≤ " : ""}{fmt(r.current)} / {fmt(r.target)}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : <p className="text-sm text-gray-600">You're at the top level. Keep your numbers up to stay here.</p>}
                </CardContent>
              </Card>

              <div className="grid grid-cols-2 gap-3">
                {[
                  ["Completed bookings", stats.completed_bookings],
                  ["Rating", `${stats.rating || "-"} (${stats.review_count})`],
                  ["Response rate", `${fmt(stats.response_rate)}%`],
                  ["Cancellations", `${fmt(stats.cancellation_rate)}%`],
                ].map(([l, v]) => (
                  <Card key={l}><CardContent className="p-3"><p className="text-xs text-gray-500">{l}</p><p className="text-lg font-bold">{v}</p></CardContent></Card>
                ))}
              </div>

              <Card data-testid="profile-completion-card">
                <CardHeader className="pb-2"><CardTitle className="text-base">Profile completion: {profile.percent}%</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  <Bar pct={profile.percent} />
                  {profile.percent < 100 && <p className="text-xs text-gray-500">What's left to do:</p>}
                  {profile.items.map((i) => (
                    <div key={i.key} className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2">{i.done ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <Circle className="h-4 w-4 text-gray-300" />}<span className={i.done ? "text-gray-500 line-through" : ""}>{i.label}</span></span>
                      {!i.done && <button type="button" className="text-xs text-purple-700 underline" onClick={() => navigate(i.path)}>Do it</button>}
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card data-testid="achievements-card">
                <CardHeader className="pb-2"><CardTitle className="text-base">Achievements ({earned}/{achievements.length})</CardTitle></CardHeader>
                <CardContent className="grid grid-cols-2 gap-2">
                  {achievements.map((a) => (
                    <div key={a.key} className={`rounded-lg border p-2 text-sm ${a.earned ? "bg-purple-50 border-purple-200" : "opacity-50"}`}>
                      <div className="font-medium">{a.emoji} {a.title}</div>
                      <div className="text-xs text-gray-500">{a.earned ? "Earned" : a.hint}</div>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">All levels</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {levels.map((l) => (
                    <div key={l.key} className="text-sm">
                      <p className="font-semibold">{l.emoji} {l.name}</p>
                      <p className="text-xs text-gray-500">{l.requirements.bookings}+ bookings · {l.requirements.rating}+ rating · {l.requirements.reviews}+ reviews{l.requirements.response ? ` · ${l.requirements.response}% response` : ""}{l.requirements.verified ? " · verified" : ""}</p>
                      <p className="text-xs text-gray-700">{l.benefits.join(" · ")}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </>
          );
        })()}
      </div>
    </div>
  );
}
