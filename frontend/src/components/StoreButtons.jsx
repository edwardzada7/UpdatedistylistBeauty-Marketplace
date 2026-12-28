import { APP_STORE_URL, PLAY_STORE_URL } from "@/constants/storeLinks";

const Btn = ({ href, small, label, children, testid }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" data-testid={testid}
     className="inline-flex items-center gap-3 rounded-xl bg-black px-4 py-2.5 text-white hover:bg-gray-800 transition-colors min-w-[170px]">
    {children}
    <span className="flex flex-col leading-tight text-left">
      <span className="text-[10px] opacity-80">{small}</span>
      <span className="text-base font-semibold">{label}</span>
    </span>
  </a>
);

/** iOS + Android download buttons. Simple store buttons, not the official badges. */
export default function StoreButtons({ className = "" }) {
  return (
    <div className={`flex flex-wrap items-center justify-center gap-3 ${className}`}>
      <Btn href={APP_STORE_URL} small="iPhone & iPad" label="App Store" testid="store-ios">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="3" /><circle cx="12" cy="18" r="1" fill="currentColor" /></svg>
      </Btn>
      <Btn href={PLAY_STORE_URL} small="Android" label="Google Play" testid="store-android">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 3l15 9-15 9z" /></svg>
      </Btn>
    </div>
  );
}
