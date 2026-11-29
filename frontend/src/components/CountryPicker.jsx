import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { countriesAPI } from "@/services/api";
import { loadCountries } from "@/utils/countries";

/** Lets a user pick their country. Renders nothing until more than one country is switched on. */
export default function CountryPicker({ value, onChanged }) {
  const [countries, setCountries] = useState([]);
  const [current, setCurrent] = useState(value || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadCountries().then((d) => setCountries(d.countries || [])); }, []);
  useEffect(() => { setCurrent((value || "").toUpperCase()); }, [value]);

  if (countries.length < 2) return null;
  const fallback = countries[0]?.code;
  const shown = countries.some((c) => c.code === current) ? current : fallback;

  const change = async (code) => {
    setSaving(true);
    try {
      await countriesAPI.setMine(code);
      setCurrent(code);
      toast.success("Country updated");
      onChanged?.(code);
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not change country");
    } finally { setSaving(false); }
  };

  return (
    <Card data-testid="country-picker">
      <CardHeader><CardTitle className="text-lg">Country</CardTitle></CardHeader>
      <CardContent>
        <Select value={shown} onValueChange={change} disabled={saving}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {countries.map((c) => <SelectItem key={c.code} value={c.code}>{c.flag} {c.name} ({c.currency})</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="mt-2 text-xs text-gray-500">You'll see providers and prices from this country.</p>
      </CardContent>
    </Card>
  );
}
