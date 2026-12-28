import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Copy, Download, MessageCircle, Share2, Check } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";

const BASE = "https://app.istylist.online";

/** Share & Grow: the provider's public link, QR code and ready-to-send captions. */
export default function ProviderShareKitScreen() {
  const navigate = useNavigate();
  const { userData: user } = useAuth();
  const link = `${BASE}/provider/${user?.id}`;
  const qr = `https://api.qrserver.com/v1/create-qr-code/?size=800x800&margin=10&data=${encodeURIComponent(link)}`;
  const first = (user?.name || "").trim().split(" ")[0];
  const [copied, setCopied] = useState("");

  const captions = [
    { id: "wa", title: "WhatsApp status", text: `Book me on iStylist! See my work, prices and open times, then pay safely in the app.\n${link}` },
    { id: "ig", title: "Instagram / TikTok bio", text: `Book ${first || "me"} on iStylist: ${link}` },
    { id: "client", title: "Message to a client", text: `Hi! You can now book me directly on iStylist. Pick a time that suits you and your payment is held safely until the service is done.\n${link}` },
  ];

  const copy = async (id, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(""), 1800); } catch { window.prompt("Copy this:", text); }
  };
  const share = async (text) => {
    if (navigator.share) { try { await navigator.share({ text }); return; } catch { /* cancelled */ } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };
  const downloadQr = async () => {
    try {
      const blob = await (await fetch(qr)).blob();
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "istylist-qr.png"; a.click(); URL.revokeObjectURL(a.href);
    } catch { window.open(qr, "_blank", "noopener"); }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      <div className="bg-white border-b px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-lg font-bold">Share &amp; Grow</h1>
      </div>
      <div className="max-w-2xl mx-auto p-4 space-y-4">
        <Card data-testid="share-kit-card">
          <CardContent className="p-5 flex flex-col items-center text-center gap-3">
            <img src="/logo192.png" alt="iStylist" className="h-14 w-14 rounded-2xl" onError={(e) => { e.currentTarget.style.display = "none"; }} />
            <h2 className="text-lg font-bold">Book me on iStylist</h2>
            <img src={qr} alt="QR code for your profile" className="h-56 w-56 rounded-xl bg-white border" />
            <p className="text-sm text-gray-500">Scan to open my profile</p>
            <p className="text-sm text-pink-600 break-all select-all">{link}</p>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => copy("link", link)} className="flex items-center justify-center gap-2 rounded-xl bg-pink-600 text-white font-semibold py-3">
            {copied === "link" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === "link" ? "Copied" : "Copy my link"}
          </button>
          <button type="button" onClick={() => share(`Book me on iStylist: ${link}`)} className="flex items-center justify-center gap-2 rounded-xl bg-[#25D366] text-white font-semibold py-3">
            <MessageCircle className="h-4 w-4" /> WhatsApp
          </button>
        </div>
        <button type="button" onClick={downloadQr} className="w-full flex items-center justify-center gap-2 rounded-xl border bg-white py-3 font-medium">
          <Download className="h-4 w-4" /> Download my QR code
        </button>

        <h3 className="font-bold pt-2">Ready-made captions</h3>
        {captions.map((c) => (
          <Card key={c.id}>
            <CardContent className="p-4 space-y-2">
              <p className="font-semibold">{c.title}</p>
              <p className="text-sm text-gray-600 whitespace-pre-line">{c.text}</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => copy(c.id, c.text)} className="flex-1 flex items-center justify-center gap-1 rounded-lg border py-2 text-sm font-medium">
                  {copied === c.id ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === c.id ? "Copied" : "Copy"}
                </button>
                <button type="button" onClick={() => share(c.text)} className="flex-1 flex items-center justify-center gap-1 rounded-lg border border-green-500 text-green-700 py-2 text-sm font-medium">
                  <Share2 className="h-4 w-4" /> Share
                </button>
              </div>
            </CardContent>
          </Card>
        ))}
        <p className="text-xs text-gray-500">Tip: put your link in your Instagram and TikTok bio and show your QR code at your shop or station.</p>
      </div>
    </div>
  );
}
