import { lazy } from "react";

const RELOAD_KEY = "istylist_chunk_reload_at";

export const isChunkLoadError = (err) => {
  const msg = String(err?.message || err || "");
  return (
    err?.name === "ChunkLoadError" ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    /Loading CSS chunk/i.test(msg) ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg)
  );
};

/** Reloads the page once (at most once per 30s) so a stale or failed chunk is fetched fresh. */
export const reloadOnceForChunkError = () => {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 30000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch (e) {
    // sessionStorage unavailable: fall through and reload anyway
  }
  window.location.reload();
  return true;
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Drop-in replacement for React.lazy. If the screen's chunk fails to load (flaky network,
 * or the chunk was replaced by a new deploy) it retries, then reloads once, instead of
 * leaving a blank white page until the user refreshes by hand.
 */
export default function lazyWithRetry(factory, retries = 2) {
  return lazy(async () => {
    let lastErr;
    for (let i = 0; i <= retries; i += 1) {
      try {
        return await factory();
      } catch (err) {
        lastErr = err;
        if (!isChunkLoadError(err)) throw err;
        await wait(400 * (i + 1));
      }
    }
    if (reloadOnceForChunkError()) {
      // Hold on the loading spinner while the page reloads.
      return new Promise(() => {});
    }
    throw lastErr;
  });
}
