import { countriesAPI } from "@/services/api";

let cache = null;

/** Enabled countries (cached for the session). Falls back to Nigeria only if the call fails. */
export const loadCountries = () => {
  if (!cache) {
    cache = countriesAPI.list().then((r) => r.data).catch(() => ({ default_country: "NG", countries: [] }));
  }
  return cache;
};

/**
 * Country to filter provider lists by. Returns undefined while only one country is live,
 * so Nigeria-only behaviour stays exactly as before.
 */
export const viewerCountryFilter = async (countryCode) => {
  const { countries, default_country: def } = await loadCountries();
  if (!countries || countries.length < 2) return undefined;
  const mine = (countryCode || def || "NG").toUpperCase();
  return countries.some((c) => c.code === mine) ? mine : def || "NG";
};
