import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/constants/storeLinks";

const KEY = "istylist_app_banner_dismissed";

/** Small top banner on phone browsers: "Get the iStylist app" linking to the right store. */
export default function AppDownloadBanner() {
  const [store, setStore] = useState(null);

  useEffect(() => {
    try {
      if (localStorage.getItem(KEY) === "1") return;
    } catch { /* storage blocked: still show */ }
    const ua = navigator.userAgent || "";
    if (/wv\)|; wv|IstylistApp/i.test(ua)) return; // inside an app webview
    if (/iPhone|iPad|iPod/i.test(ua)) setStore({ url: APP_STORE_URL, name: "App Store" });
    else if (/Android/i.test(ua)) setStore({ url: PLAY_STORE_URL, name: "Google Play" });
  }, []);

  if (!store) return null;
  const close = () => {
    try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ }
    setStore(null);
  };
  return (
    <div className="fixed bottom-0 inset-x-0 z-50 bg-white border-t shadow-lg px-4 py-3 flex items-center gap-3" data-testid="app-download-banner">
      <img src="/logo192.png" alt="" className="h-10 w-10 rounded-xl" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold leading-tight">Get the iStylist app</p>
        <p className="text-xs text-gray-500">Faster booking, chat and alerts</p>
      </div>
      <a href={store.url} className="rounded-full bg-pink-600 text-white text-sm font-semibold px-4 py-2" data-testid="app-banner-open">Open {store.name}</a>
      <button type="button" onClick={close} aria-label="Dismiss" className="p-1 text-gray-400"><X className="h-4 w-4" /></button>
    </div>
  );
}
