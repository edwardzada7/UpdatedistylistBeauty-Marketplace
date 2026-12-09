import GuestPromptBar from "@/components/GuestPromptBar";
import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { locationApi, getBrowserPosition } from "@/services/locationApi";
import { ArrowLeft, Search, Star, CheckCircle2, MapPin, Sparkles, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { providersAPI, stylistsAPI, aiAPI } from "@/services/api";
import AiAnswer from "@/components/AiAnswer";
import PersonAvatar, { PersonVerified } from "@/components/PersonAvatar";
import { avatarOf, locationOf } from "@/utils/profile";
import { CURRENCY, FILTER_OPTIONS, SORT_OPTIONS, SERVICE_CATALOG } from "@/utils/constants";
import LoadingSpinner from "@/components/LoadingSpinner";
import EmptyState from "@/components/EmptyState";
import BottomNavigation from "@/components/BottomNavigation";
import Footer from "@/components/Footer";
import SponsoredStrip from "@/components/SponsoredStrip";
import CertifiedBadge from "@/components/CertifiedBadge";
import ProBadge from "@/components/ProBadge";
import LevelBadge from "@/components/LevelBadge";
import { viewerCountryFilter } from "@/utils/countries";

const LEVEL_RANK = { bronze: 1, silver: 2, gold: 3, platinum: 4 };

const ProvidersListScreen = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const serviceFilter = searchParams.get("service");
  const categoryFilter = searchParams.get("category");
  
  const [providers, setProviders] = useState([]);
  const [filteredProviders, setFilteredProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState(searchParams.get("q") || "");
  const [aiText, setAiText] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSummary, setAiSummary] = useState("");
  const [aiHelp, setAiHelp] = useState(null);
  const [aiMaxPrice, setAiMaxPrice] = useState(null);
  const [filterVerified, setFilterVerified] = useState(FILTER_OPTIONS.ALL);
  const [typeFilter, setTypeFilter] = useState("all"); // all | individual | business | creator
  const [genderFilter, setGenderFilter] = useState("all"); // all | male | female
  const [sortBy, setSortBy] = useState(SORT_OPTIONS.RECOMMENDED);
  const { userData } = useAuth();
  const [coords, setCoords] = useState(null); // viewer position for "Near you"
  const [areas, setAreas] = useState([]);
  const [areaFilter, setAreaFilter] = useState("all");

  // Saved location first (no permission prompt); GPS only when the viewer asks.
  useEffect(() => {
    if (userData?.latitude != null && userData?.longitude != null) setCoords({ lat: userData.latitude, lng: userData.longitude });
  }, [userData?.latitude, userData?.longitude]);
  useEffect(() => {
    locationApi.areas().then((r) => setAreas(r.data?.areas || [])).catch(() => undefined);
  }, []);

  const nearMe = async () => {
    try {
      const pos = await getBrowserPosition();
      setCoords({ lat: pos.latitude, lng: pos.longitude });
      setSortBy("nearest");
    } catch (e) {
      toast.error(e.message);
    }
  };

  const fetchProviders = useCallback(async () => {
    try {
      // First try to get providers with services (Phase 1.4)
      const filters = { include_new: true }; // "All" lists every provider, including those who have not added a service yet
      if (serviceFilter) filters.serviceId = serviceFilter;
      if (categoryFilter) filters.categoryId = categoryFilter;
      if (coords) { filters.lat = coords.lat; filters.lng = coords.lng; }
      if (areaFilter !== "all") filters.areaId = areaFilter;
      const ctry = await viewerCountryFilter(userData?.country_code);
      if (ctry) filters.country = ctry;
      
      try {
        const response = await providersAPI.getWithServices(filters);
        setProviders(response.data || []);
      } catch (err) {
        // Fallback to legacy stylists API
        console.log("Falling back to legacy stylists API");
        const response = await stylistsAPI.getAll({ sortBy });
        // Transform to new format
        const transformed = (response.data || []).map(s => ({
          provider_id: s.user_id,
          name: s.user_name || "Provider",
          bio: s.bio,
          location: s.location,
          rating: s.rating || 0,
          is_verified: s.is_verified,
          is_premium: s.is_premium,
          starting_price: s.hourly_rate,
          primary_service: null,
          active_service_count: 0,
          services: []
        }));
        setProviders(transformed);
      }
    } catch (error) {
      console.error("Failed to fetch providers:", error);
      toast.error("Failed to load providers");
      setProviders([]);
    } finally {
      setLoading(false);
    }
    // sortBy is intentionally omitted from deps: it's only passed to the
    // legacy fallback API, and sorting is re-applied client-side in
    // applyFilters() whenever sortBy changes. Including sortBy here would
    // cause an unnecessary server round-trip on every sort change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceFilter, categoryFilter, coords, areaFilter]);

  const runAiSearch = async (e, override) => {
    e?.preventDefault?.();
    const q = (typeof override === "string" ? override : aiText).trim();
    if (q.length < 2 || aiBusy) return;
    setAiBusy(true);
    try {
      const { data } = await aiAPI.search(q);
      if (data.intent === "help") {
        // A question, not a search: show the answer with buttons instead of changing the filters.
        setAiHelp({ reply: data.reply, links: data.links || [] });
        setAiSummary("");
        return;
      }
      setAiHelp(null);
      const next = new URLSearchParams();
      if (data.category_id) next.set("category", data.category_id);
      if (data.service_id) next.set("service", data.service_id);
      setSearchParams(next);
      setSearchQuery(data.location || "");
      setAiMaxPrice(data.max_price || null);
      if (data.provider_type) setTypeFilter(data.provider_type);
      else setTypeFilter("all");
      if (data.sort === "price-low") setSortBy(SORT_OPTIONS.PRICE_LOW);
      else if (data.sort === "price-high") setSortBy(SORT_OPTIONS.PRICE_HIGH);
      else if (data.sort === "premium") setSortBy(SORT_OPTIONS.RECOMMENDED);
      setAiSummary(data.summary || "Showing matching providers");
    } catch (err) {
      const d = err?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "AI search is unavailable right now. Use the normal search below.");
    } finally {
      setAiBusy(false);
    }
  };

  const aiFromHome = searchParams.get("ai");
  const aiFromHomeDone = useRef(false);
  useEffect(() => {
    if (aiFromHome && !aiFromHomeDone.current) {
      aiFromHomeDone.current = true;
      setAiText(aiFromHome);
      runAiSearch(null, aiFromHome);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiFromHome]);

  const clearAiSearch = () => {
    setSearchParams(new URLSearchParams());
    setSearchQuery("");
    setAiMaxPrice(null);
    setTypeFilter("all");
    setAiSummary("");
    setAiHelp(null);
    setAiText("");
  };

  const applyFilters = useCallback(() => {
    let filtered = [...providers];
    if (aiMaxPrice) {
      filtered = filtered.filter((p) => !p.starting_price || p.starting_price <= aiMaxPrice);
    }

    // Search filter
    if (searchQuery) {
      filtered = filtered.filter(
        (p) =>
          p.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.location?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.primary_service?.toLowerCase().includes(searchQuery.toLowerCase())
      );
    }

    // Verified filter
    if (filterVerified === FILTER_OPTIONS.VERIFIED) {
      filtered = filtered.filter((p) => p.is_verified);
    } else if (filterVerified === FILTER_OPTIONS.PREMIUM) {
      filtered = filtered.filter((p) => p.is_premium);
    }

    // Sort
    if (sortBy === SORT_OPTIONS.PRICE_LOW) {
      filtered.sort((a, b) => (a.starting_price || 0) - (b.starting_price || 0));
    } else if (sortBy === SORT_OPTIONS.PRICE_HIGH) {
      filtered.sort((a, b) => (b.starting_price || 0) - (a.starting_price || 0));
    } else if (sortBy === "nearest") {
      filtered.sort((a, b) => (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity));
    } else if (sortBy === SORT_OPTIONS.RECOMMENDED) {
      filtered.sort((a, b) => {
        if (b.is_premium !== a.is_premium) return b.is_premium - a.is_premium;
        const lr = (LEVEL_RANK[b.growth_level] || 0) - (LEVEL_RANK[a.growth_level] || 0);
        if (lr !== 0) return lr;
        if (b.is_verified !== a.is_verified) return b.is_verified - a.is_verified;
        return (b.rating || 0) - (a.rating || 0);
      });
    }

    if (genderFilter !== "all") {
      filtered = filtered.filter((p) => (p.available_genders || []).includes(genderFilter));
    }
    if (typeFilter !== "all") {
      filtered = filtered.filter((p) => (p.provider_type === "creator" ? "creator" : (p.provider_type === "business" || p.account_type === "business") ? "business" : "individual") === typeFilter);
    }
    setFilteredProviders(filtered);
  }, [providers, searchQuery, filterVerified, sortBy, typeFilter, genderFilter, aiMaxPrice]);

  useEffect(() => {
    fetchProviders();
  }, [serviceFilter, categoryFilter, fetchProviders]);

  useEffect(() => {
    applyFilters();
  }, [providers, searchQuery, filterVerified, sortBy, typeFilter, aiMaxPrice, applyFilters]);

  // Get service name for filter display
  const getServiceName = () => {
    if (!serviceFilter) return null;
    for (const cat of Object.values(SERVICE_CATALOG)) {
      if (cat.services[serviceFilter]) {
        return cat.services[serviceFilter].name;
      }
    }
    return serviceFilter;
  };

  const filterServiceName = getServiceName();

  return (
    <div className="min-h-screen bg-gray-50">
      <GuestPromptBar />
      {/* Header */}
      <header className="bg-white shadow-sm border-b sticky top-0 z-10">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center gap-4 mb-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(-1)}
              data-testid="back-btn"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <h1 className="text-xl font-bold">Browse Providers</h1>
              {filterServiceName && (
                <p className="text-sm text-purple-600">
                  Showing: {filterServiceName}
                </p>
              )}
            </div>
          </div>

          <div className="flex gap-2" data-testid="provider-type-tabs">
            {[["all", "All"], ["individual", "Individual"], ["business", "Business"], ["creator", "Creators"]].map(([k, label]) => (
              <button key={k} type="button" onClick={() => setTypeFilter(k)}
                className={`rounded-full border px-4 py-1.5 text-sm font-medium ${typeFilter === k ? "bg-purple-600 text-white border-purple-600" : "bg-white text-gray-700"}`}>
                {label}
              </button>
            ))}
            {[["male", "Male"], ["female", "Female"]].map(([k, label]) => (
              <button key={k} type="button" onClick={() => setGenderFilter(genderFilter === k ? "all" : k)}
                className={`rounded-full border px-4 py-1.5 text-sm font-medium ${genderFilter === k ? "bg-purple-600 text-white border-purple-600" : "bg-white text-gray-700"}`}>
                {label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name, location, or service..."
              className="pl-10"
              data-testid="search-input"
            />
          </div>

          {/* AI search */}
          <form onSubmit={runAiSearch} className="mt-2 flex gap-2" data-testid="ai-search-form">
            <div className="relative flex-1">
              <Sparkles className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-purple-500" />
              <Input
                value={aiText}
                onChange={(e) => setAiText(e.target.value)}
                placeholder='Find a provider ("barber in Lekki under 5000") or ask ("how do I book?")'
                className="pl-10"
                maxLength={200}
                data-testid="ai-search-input"
              />
            </div>
            <button type="submit" disabled={aiBusy || aiText.trim().length < 2} className="rounded-md bg-purple-600 px-4 text-sm font-medium text-white disabled:opacity-60" data-testid="ai-search-btn">
              {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Ask AI"}
            </button>
          </form>
          {aiHelp && (
            <div className="mt-2"><AiAnswer reply={aiHelp.reply} links={aiHelp.links} onClose={() => setAiHelp(null)} /></div>
          )}
          {aiSummary && (
            <div className="mt-2 flex items-center justify-between rounded-md bg-purple-50 px-3 py-2 text-xs text-purple-800" data-testid="ai-search-summary">
              <span>{aiSummary}{aiMaxPrice ? ` · up to ${CURRENCY}${aiMaxPrice.toLocaleString()}` : ""}</span>
              <button type="button" onClick={clearAiSearch} aria-label="Clear AI search"><X className="h-4 w-4" /></button>
            </div>
          )}
        </div>
      </header>

      {/* Filters */}
      <div className="bg-white border-b sticky top-[88px] z-10">
        <div className="container mx-auto px-4 py-3">
          <div className="flex gap-2 overflow-x-auto">
            <Select value={filterVerified} onValueChange={setFilterVerified}>
              <SelectTrigger className="w-[140px]" data-testid="filter-verified">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Providers</SelectItem>
                <SelectItem value="verified">Verified Only</SelectItem>
                <SelectItem value="premium">Premium Only</SelectItem>
              </SelectContent>
            </Select>

            <Select value={sortBy} onValueChange={setSortBy}>
              <SelectTrigger className="w-[140px]" data-testid="sort-by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="premium">Recommended</SelectItem>
                <SelectItem value="nearest" disabled={!coords}>Nearest first</SelectItem>
                <SelectItem value="price-low">Price: Low to High</SelectItem>
                <SelectItem value="price-high">Price: High to Low</SelectItem>
              </SelectContent>
            </Select>

            <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} className="h-10 rounded-md border border-input bg-background px-2 text-sm max-w-[160px]" data-testid="area-filter" aria-label="Filter by area">
              <option value="all">All areas</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <Button type="button" variant="outline" onClick={nearMe} data-testid="near-me"><MapPin className="h-4 w-4 mr-1" />Near me</Button>

            {filterServiceName && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate("/user/providers", { replace: true })}
                className="whitespace-nowrap"
              >
                Clear filter ✕
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Providers List */}
      <div className="container mx-auto px-4 py-6 pb-24 sm:pb-6">
        {loading ? (
          <LoadingSpinner message="Loading providers..." />
        ) : filteredProviders.length === 0 ? (
          <EmptyState
            title="No providers found"
            description={filterServiceName 
              ? `No providers offering ${filterServiceName} yet. Try browsing all providers.`
              : "Try adjusting your search or filters"
            }
            actionLabel={filterServiceName ? "Browse all providers" : "Clear filters"}
            onAction={() => {
              setSearchQuery("");
              setFilterVerified(FILTER_OPTIONS.ALL);
              if (filterServiceName) navigate("/user/providers", { replace: true });
            }}
          />
        ) : (
          <div className="space-y-4">
            <div className="-mx-4"><SponsoredStrip types="profile" title="Sponsored providers" /></div>
            <p className="text-sm text-gray-600">
              {filteredProviders.length} provider{filteredProviders.length !== 1 ? "s" : ""} found
            </p>

            {filteredProviders.map((provider) => (
              <Card
                key={provider.provider_id}
                className="cursor-pointer hover:shadow-lg transition-all"
                onClick={() => navigate(`/user/providers/${provider.provider_id}`)}
                data-testid={`provider-card-${provider.provider_id}`}
              >
                <CardContent className="p-4">
                  <div className="flex gap-4">
                    {/* Avatar */}
                    <PersonAvatar
                      id={provider.provider_id ?? provider.user_id}
                      src={avatarOf(provider)}
                      name={provider.display_name || provider.name}
                      size={64}
                      presence
                    />

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          {/* Phase 1.9 - Use display_name */}
                          <h3 className="font-semibold text-lg flex flex-wrap items-center gap-x-1 gap-y-1 min-w-0">
                            <span className="break-words min-w-0">{provider.display_name || provider.name || "Provider"}</span>
                            <PersonVerified id={provider.provider_id ?? provider.user_id} verified={provider.is_verified} size={18} />
                            <ProBadge pro={provider.is_pro} />
                            <CertifiedBadge certified={provider.is_certified} />
                          </h3>
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            {/* Phase 1.9 - Show business badge */}
                            <LevelBadge level={provider.growth_level} />
                            {provider.provider_type === "business" && (
                              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                                Business
                              </Badge>
                            )}
                            {provider.provider_type === "creator" && (
                              <Badge variant="outline" className="bg-pink-50 text-pink-700 border-pink-200">
                                Creator
                              </Badge>
                            )}
                            {provider.is_premium && (
                              <Badge variant="secondary" className="bg-amber-50 text-amber-700 border-amber-200">
                                <Star className="h-3 w-3 mr-1 fill-amber-700" />
                                Premium
                              </Badge>
                            )}
                            {provider.active_service_count === 0 && (
                              <Badge variant="secondary" className="bg-gray-100 text-gray-600">New · no services yet</Badge>
                            )}
                            {provider.active_service_count > 0 && (
                              <Badge variant="secondary" className="bg-purple-50 text-purple-700 border-purple-200">
                                <Sparkles className="h-3 w-3 mr-1" />
                                {provider.active_service_count} services
                              </Badge>
                            )}
                          </div>
                          {provider.provider_type === "business" && provider.workspace_photos?.length > 0 && (
                            <div className="flex gap-1.5 mt-2" data-testid="provider-card-photos">
                              {provider.workspace_photos.slice(0, 3).map((u, i) => (
                                <img key={i} src={u} alt="Shop" loading="lazy" className="h-14 w-14 rounded-lg object-cover" />
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-xs text-gray-500">From</p>
                          <p className="text-2xl font-bold text-purple-600">
                            {CURRENCY}{(provider.starting_price || 0).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      {/* Primary Service */}
                      {provider.primary_service && (
                        <p className="text-sm text-purple-600 mt-1">
                          {provider.primary_service}
                        </p>
                      )}

                      {/* Phase 1.9 - Show only city portion of location (no full address) */}
                      {locationOf(provider) && (
                        <p className="text-sm text-gray-600 mt-2 flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {provider.area_name || locationOf(provider).split(',')[0]}
                          {provider.distance_km != null && <span className="text-purple-700 font-medium"> · {provider.distance_km} km</span>}
                        </p>
                      )}

                      {provider.rating > 0 && (
                        <div className="flex items-center gap-1 mt-2">
                          <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                          <span className="text-sm font-medium">{provider.rating.toFixed(1)}</span>
                        </div>
                      )}

                      {/* Service Preview */}
                      {provider.services && provider.services.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1">
                          {provider.services.slice(0, 3).map(svc => (
                            <span 
                              key={svc.sub_service_id || svc.id}
                              className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded"
                            >
                              {svc.sub_service_name || svc.service_name}
                            </span>
                          ))}
                          {provider.services.length > 3 && (
                            <span className="text-xs text-gray-400">
                              +{provider.services.length - 3} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Navigation */}
      <Footer />
      <BottomNavigation />
    </div>
  );
};

export default ProvidersListScreen;
