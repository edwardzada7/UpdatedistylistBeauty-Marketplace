import { useRef, useState } from "react";
import { Loader2, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { aiAPI } from "@/services/api";
import AiAnswer from "@/components/AiAnswer";

const SUGGESTIONS = ["How do I reschedule a booking?", "What fees does iStylist charge?", "When do sellers get paid?"];

/** Small Q&A helper shown above the support form. Hands over to a ticket when unsure. */
export default function SupportAssistant({ onTicket }) {
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState(false);
  const end = useRef(null);

  const send = async (q) => {
    const content = (q ?? text).trim();
    if (!content || busy) return;
    const next = [...msgs, { role: "user", content }];
    setMsgs(next);
    setText("");
    setBusy(true);
    try {
      const r = await aiAPI.support(next.slice(-10));
      setMsgs([...next, { role: "assistant", content: r.data.reply || "Sorry, I couldn't answer that.", links: r.data.links || [] }]);
      if (r.data.suggest_ticket) setTicket(true);
    } catch (e) {
      const d = e?.response?.data?.detail;
      setMsgs([...next, { role: "assistant", content: typeof d === "string" ? d : "The assistant is unavailable right now. Please use the form below." }]);
      setTicket(true);
    } finally {
      setBusy(false);
      setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
    }
  };

  return (
    <Card className="mb-4 border-purple-200" data-testid="support-assistant">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><Sparkles className="h-4 w-4 text-purple-600" />Ask our assistant</CardTitle>
        <CardDescription>Quick answers about bookings, fees and payouts. It can make mistakes; for anything about your money or account, send us a message below.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {msgs.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => send(s)} className="rounded-full border px-3 py-1 text-xs text-purple-700 hover:bg-purple-50">{s}</button>
            ))}
          </div>
        )}
        {msgs.length > 0 && (
          <div className="max-h-72 overflow-y-auto space-y-2">
            {msgs.map((m, i) => (
              m.role === "assistant" && m.links?.length ? (
                <AiAnswer key={i} reply={m.content} links={m.links.filter((l) => l.key !== "support")} />
              ) : (
                <div key={i} className={`text-sm rounded-lg px-3 py-2 whitespace-pre-wrap ${m.role === "user" ? "bg-purple-600 text-white ml-8" : "bg-gray-100 text-gray-800 mr-8"}`}>{m.content}</div>
              )
            ))}
            {busy && <div className="text-xs text-gray-500 flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />Thinking...</div>}
            <div ref={end} />
          </div>
        )}
        {ticket && (
          <Button type="button" variant="outline" size="sm" onClick={onTicket} data-testid="assistant-open-ticket">Send a message to our team</Button>
        )}
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex gap-2">
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question..." maxLength={500} data-testid="assistant-input" />
          <Button type="submit" disabled={busy || !text.trim()} className="bg-purple-600 hover:bg-purple-700" aria-label="Send"><Send className="h-4 w-4" /></Button>
        </form>
      </CardContent>
    </Card>
  );
}
