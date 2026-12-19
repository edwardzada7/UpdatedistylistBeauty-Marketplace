import AppTour from "@/components/AppTour";
import GuestPromptBar from "@/components/GuestPromptBar";
import { PENDING_INVITE_KEY } from "@/screens/GroupInviteScreen";
import SeasonBanner from "@/components/SeasonBanner";
import { useState, useEffect, useCallback } from "react";
import DiscoverSections from "@/components/DiscoverSections";
import SponsoredStrip from "@/components/SponsoredStrip";
import EventsStrip from "@/components/EventsStrip";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Scissors, Wallet, User, Star, CheckCircle2, Grid3X3, Sparkles, Heart, ShoppingBag, Users, HelpCircle } from "lucide-react";
import { toast } from "sonner";
import api, { stylistsAPI, feedAPI, providersAPI } from "@/services/api";
import CertifiedBadge from "@/components/CertifiedBadge";
import ProBadge from "@/components/ProBadge";
import LevelBadge from "@/components/LevelBadge";
import { viewerCountryFilter } from "@/utils/countries";
import { useAuth } from "@/contexts/AuthContext";
import { CustomRequestBanner } from "@/components/CustomRequestEntry";
import { APP_NAME, APP_TAGLINE, CURRENCY, SERVICE_CATEGORIES } from "@/utils/constants";
import BottomNavigation from "@/components/BottomNavigation";
import UsernamePrompt from "@/components/UsernamePrompt";
import TodayQueue from "@/components/TodayQueue";
import CustomiseHome from "@/components/CustomiseHome";
import MyUsernameChip from "@/components/MyUsernameChip";
import { useDashboardPrefs } from "@/hooks/useDashboardPrefs";
import ProviderBadges from "@/components/ProviderBadges";
import Footer from "@/components/Footer";
import LoadingSpinner from "@/components/LoadingSpinner";
import NotificationBell from "@/components/NotificationBell";
import { timeAgoShort } from "@/utils/timeAgo";
import PersonAvatar, { PersonVerified } from "@/components/PersonAvatar";
import { avatarOf, locationOf } from "@/utils/profile";
import LocationChip from "@/components/LocationChip";
import { LiveClock } from "@/components/LiveClock";

const HomeScreen = () => {
  const navigate = useNavigate();
  const { hidden, order, save: savePrefs } = useDashboardPrefs();
  const orderOf = (k) => (k === "today" ? 0 : 1 + Math.max(0, order.indexOf(k)));
  const [aiQuery, setAiQuery] = useState("");
  const { displayName, isProvider, userData } = useAuth();
  const [rankedProviders, setRankedProviders] = useState([]);
  const [allProviders, setAllProviders] = useState([]);
  const [recentProviders, setRecentProviders] = useState([]);
  const [providerTab, setProviderTab] = useState("all"); // all | individual | business
  const isBiz = (p) => p.provider_type === "business" || p.account_type === "business";
  const topProviders = (providerTab === "all" ? rankedProviders : rankedProviders.filter((p) => (providerTab === "creator" ? p.provider_type === "creator" : providerTab === "event_planner" ? p.provider_type === "event_planner" : providerTab === "business" ? isBiz(p) : (!isBiz(p) && p.provider_type !== "creator" && p.provider_type !== "event_planner")))).slice(0, providerTab === "all" ? 3 : 6);
  const [loading, setLoading] = useState(true);
  const [feedPreview, setFeedPreview] = useState([]);
  const [loadingFeed, setLoadingFeed] = useState(true);

  // If this person just signed up from a group invitation email, link their new account to the invited seat.
  useEffect(() => {
    if (!userData?.auth_id) return;
    let token = null;
    try {
      token = localStorage.getItem(PENDING_INVITE_KEY);
    } catch {
      token = null;
    }
    if (!token) return;
    api
      .post("/groups/claim-invite", { token })
      .catch(() => {})
      .finally(() => {
        try {
          localStorage.removeItem(PENDING_INVITE_KEY);
        } catch {
          /* ignore */
        }
      });
  }, [userData?.auth_id]);

  // If this person just signed up from a group invitation email, link their new account to the invited seat.
  useEffect(() => {
    if (!userData?.auth_id) return;
    let token = null;
    try {
      token = localStorage.getItem(PENDING_INVITE_KEY);
    } catch {
      token = null;
    }
    if (!token) return;
    api
      .post("/groups/claim-invite", { token })
      .catch(() => {})
      .finally(() => {
        try {
          localStorage.removeItem(PENDING_INVITE_KEY);
        } catch {
          /* ignore */
        }
      });
  }, [userData?.auth_id]);

  // Redirect providers to dashboard
  useEffect(() => {
    if (isProvider) {
      navigate("/dashboard", { replace: true });
    }
  }, [isProvider, navigate]);

  const fetchTopProviders = useCallback(async () => {
    try {
      let allProviders;
      try {
        // Same data as the Providers page: price, rating, area, services
        const ctry = await viewerCountryFilter(userData?.country_code);
        const response = await providersAPI.getWithServices({ ...(ctry ? { country: ctry } : {}), include_new: true });
        allProviders = (response.data || []).map((p) => ({ ...p, user_id: p.provider_id, user_name: p.name }));
      } catch (err) {
        const response = await stylistsAPI.getAll({ verifiedOnly: true, sortBy: "premium" });
        allProviders = (response.data || []).map((s) => ({
          ...s,
          name: s.user_name,
          starting_price: s.hourly_rate,
          rating: s.rating || 0,
          active_service_count: 0,
          services: [],
        }));
      }
      const newest = [...allProviders].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)).slice(0, 8);
      setRecentProviders(newest);
      allProviders = allProviders.filter((p) => (p.active_service_count ?? 1) > 0);
      const verified = allProviders.filter((p) => p.is_verified);
      const rank = (p) => (p.is_pro ? 2 : 0) + (p.is_premium ? 1 : 0);
      const ranked = [...verified].sort((x, y) => rank(y) - rank(x) || (y.rating || 0) - (x.rating || 0));
      setRankedProviders(ranked);
      setAllProviders(allProviders);

    } catch (error) {
      console.error("Failed to fetch providers:", error);
    } finally {
      setLoading(false);
    }
  }, [userData?.country_code]);

  // Phase 4 - lightweight feed preview (top 4 newest posts). Fails silently
  // if the social-feed migration hasn't been applied.
  const fetchFeedPreview = useCallback(async () => {
    try {
      const res = await feedAPI.list(userData?.auth_id, 4, 0);
      setFeedPreview(res.data?.posts || []);
    } catch (err) {
      // 503 = migration not applied; silently ignore
      setFeedPreview([]);
    } finally {
      setLoadingFeed(false);
    }
  }, [userData?.auth_id]);

  useEffect(() => {
    fetchTopProviders();
    fetchFeedPreview();
  }, [fetchTopProviders, fetchFeedPreview]);

  const firstName = displayName.split(" ")[0];

  return (
    <div className="min-h-screen bg-gradient-to-br from-pink-50 via-purple-50 to-indigo-50">
      <GuestPromptBar />
      <AppTour authId={userData?.auth_id} isProvider={false} />
      {/* Header */}
      <header className="bg-white shadow-sm border-b">
        <div className="container mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-pink-500 via-purple-500 to-indigo-500 rounded-xl flex items-center justify-center text-white font-bold">
              i
            </div>
            <div>
              <h1 className="text-xl font-bold bg-gradient-to-r from-pink-600 via-purple-600 to-indigo-600 bg-clip-text text-transparent">
                {APP_NAME}
              </h1>
              <p className="text-xs text-gray-500">{APP_TAGLINE}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <NotificationBell />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/profile")}
              className="flex items-center gap-2"
            >
              <User className="h-4 w-4" />
              <span className="hidden sm:inline">{displayName}</span>
            </Button>
          </div>
        </div>
      </header>
      <SeasonBanner />

      {/* Hero Section */}
      <div className="container mx-auto px-4 py-8">
        <UsernamePrompt />
        <div className="text-center mb-8">
          <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-3">
            Welcome, {firstName}! 👋
          </h2>
          {userData?.auth_id && <MyUsernameChip />}
          <p className="text-sm text-gray-500 mb-1"><LiveClock /></p>
          <p className="text-gray-600 mb-3">
            {APP_TAGLINE}
          </p>
          <div className="mb-4"><LocationChip areaId={userData?.area_id} address={userData?.location_address} /></div>
          <form
            onSubmit={(e) => { e.preventDefault(); const q = aiQuery.trim(); if (q.length >= 2) navigate(`/providers?ai=${encodeURIComponent(q)}`); }}
            className="mx-auto mb-6 flex max-w-xl gap-2"
            data-testid="home-ai-search"
          >
            <div className="relative flex-1">
              <Sparkles className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-purple-500" />
              <input
                value={aiQuery}
                onChange={(e) => setAiQuery(e.target.value)}
                maxLength={200}
                placeholder='Ask AI: "barber in Lekki" or "how do I book?"'
                className="h-11 w-full rounded-full border border-purple-200 bg-white pl-10 pr-4 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-purple-300"
                data-testid="home-ai-input"
              />
            </div>
            <button type="submit" disabled={aiQuery.trim().length < 2} className="h-11 rounded-full bg-purple-600 px-5 text-sm font-medium text-white disabled:opacity-60" data-testid="home-ai-btn">Ask AI</button>
          </form>
        </div>

        {userData?.auth_id && <CustomiseHome hidden={hidden} order={order} onSave={savePrefs} />}
        <div className="flex flex-col">
        <div className={`w-full ${hidden.has("today") ? "hidden" : ""}`} style={{ order: orderOf("today") }}>
        <TodayQueue />
        </div>

        <div className={`w-full ${hidden.has("group") ? "hidden" : ""}`} style={{ order: orderOf("group") }}>
        {/* Group booking: a full card so it is easy to find */}
        <div
          data-tour="group"
          className="max-w-5xl mx-auto mb-6 rounded-2xl bg-gradient-to-r from-purple-600 to-pink-500 p-5 sm:p-6 text-white shadow-md"
          data-testid="group-booking-card"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex items-center gap-4 flex-1">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/20"><Users className="h-7 w-7" /></div>
              <div>
                <h3 className="text-xl font-bold">Group booking</h3>
                <p className="text-sm text-white/90">Bridal party, family or friends? Invite everyone and book beauty together.</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <button type="button" onClick={() => navigate("/groups/new")} className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-purple-700 hover:bg-purple-50" data-testid="group-start-btn">Start a group booking</button>
              <button type="button" onClick={() => navigate("/groups")} className="text-sm font-medium underline">My groups</button>
            </div>
          </div>
        </div>
        </div>

        <div className={`w-full ${hidden.has("quick") ? "hidden" : ""}`} style={{ order: orderOf("quick") }}>
        {/* Quick Actions */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 max-w-5xl mx-auto mb-8">
          <Card
            className="cursor-pointer hover:shadow-lg transition-all hover:scale-105"
            onClick={() => navigate("/services")}
          >
            <CardContent className="flex items-center gap-4 p-6">
              <div className="p-3 bg-pink-100 rounded-full">
                <Grid3X3 className="h-6 w-6 text-pink-600" />
              </div>
              <div>
                <h3 className="font-semibold text-lg">Services</h3>
                <p className="text-sm text-gray-600">Browse categories</p>
              </div>
            </CardContent>
          </Card>

          <Card
            className="cursor-pointer hover:shadow-lg transition-all hover:scale-105"
            onClick={() => navigate("/user/providers")}
          >
            <CardContent className="flex items-center gap-4 p-6">
              <div className="p-3 bg-purple-100 rounded-full">
                <Scissors className="h-6 w-6 text-purple-600" />
              </div>
              <div>
                <h3 className="font-semibold text-lg">Providers</h3>
                <p className="text-sm text-gray-600">Find services</p>
              </div>
            </CardContent>
          </Card>

          <Card
            className="cursor-pointer hover:shadow-lg transition-all hover:scale-105"
            onClick={() => navigate("/shop")}
            data-testid="home-shop-card"
          >
            <CardContent className="flex items-center gap-4 p-6">
              <div className="p-3 bg-orange-100 rounded-full">
                <ShoppingBag className="h-6 w-6 text-orange-600" />
              </div>
              <div>
                <h3 className="font-semibold text-lg">Shop</h3>
                <p className="text-sm text-gray-600">Beauty products</p>
              </div>
            </CardContent>
          </Card>

          <Card
            className="cursor-pointer hover:shadow-lg transition-all hover:scale-105"
            onClick={() => navigate("/play")}
            data-testid="home-play-card"
          >
            <CardContent className="flex items-center gap-4 p-6">
              <div className="p-3 bg-purple-100 rounded-full">
                <Sparkles className="h-6 w-6 text-purple-600" />
              </div>
              <div>
                <h3 className="font-semibold text-lg">Games</h3>
                <p className="text-sm text-gray-600">iStylist Run and Match</p>
              </div>
            </CardContent>
          </Card>

          <Card
            className="cursor-pointer hover:shadow-lg transition-all hover:scale-105"
            onClick={() => navigate("/wallet")}
          >
            <CardContent className="flex items-center gap-4 p-6">
              <div className="p-3 bg-green-100 rounded-full">
                <Wallet className="h-6 w-6 text-green-600" />
              </div>
              <div>
                <h3 className="font-semibold text-lg">Wallet</h3>
                <p className="text-sm text-gray-600">Manage balance</p>
              </div>
            </CardContent>
          </Card>

          <Card
            className="cursor-pointer hover:shadow-lg transition-all hover:scale-105"
            onClick={() => navigate("/help")}
          >
            <CardContent className="flex items-center gap-4 p-6">
              <div className="p-3 bg-blue-100 rounded-full">
                <HelpCircle className="h-6 w-6 text-blue-600" />
              </div>
              <div>
                <h3 className="font-semibold text-lg">Help Center</h3>
                <p className="text-sm text-gray-600">How booking, wallet and groups work</p>
              </div>
            </CardContent>
          </Card>

        </div>

        <div className="max-w-4xl mx-auto -mx-4"><SponsoredStrip types="profile,service" title="Sponsored" /></div>
        </div>

        <div className={`w-full ${hidden.has("categories") ? "hidden" : ""}`} style={{ order: orderOf("categories") }}>
        {/* Service Categories Preview */}
        <div className="max-w-4xl mx-auto mb-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xl font-bold text-gray-900">
              <Sparkles className="inline h-5 w-5 mr-2 text-purple-500" />
              Service Categories
            </h3>
            <Button variant="link" onClick={() => navigate("/services")} size="sm">
              View All →
            </Button>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
            {SERVICE_CATEGORIES.slice(0, 6).map((category) => (
              <Card
                key={category.id}
                className="cursor-pointer hover:shadow-md transition-all hover:scale-105"
                onClick={() => navigate("/services")}
              >
                <CardContent className="p-4 text-center">
                  <span className="text-2xl">{category.icon}</span>
                  <p className="text-xs font-medium text-gray-600 mt-2 line-clamp-1">
                    {category.name.split(" ")[0]}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
        </div>

        <div className={`w-full ${hidden.has("events") ? "hidden" : ""}`} style={{ order: orderOf("events") }}>
        <div className="max-w-4xl mx-auto"><EventsStrip /></div>
        </div>

        {!isProvider && <div className="w-full max-w-4xl mx-auto px-4" style={{ order: orderOf("discover") }}><CustomRequestBanner className="mb-4" /></div>}

        <div className={`w-full ${hidden.has("discover") ? "hidden" : ""}`} style={{ order: orderOf("discover") }}>
        <DiscoverSections providers={allProviders} recent={recentProviders} areaId={userData?.area_id} />
        </div>

        <div className={`w-full ${hidden.has("featured") ? "hidden" : ""}`} style={{ order: orderOf("featured") }}>
        {/* Top Verified Providers */}
        <div className="max-w-4xl mx-auto">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xl font-bold text-gray-900">✨ Top Verified Providers</h3>
            <Button variant="link" onClick={() => navigate("/user/providers")} size="sm">
              View All →
            </Button>
          </div>

          <div className="flex flex-wrap gap-2 mb-4" data-testid="home-provider-tabs">
            {[["all", "All"], ["individual", "Independent"], ["business", "Business"], ["creator", "Creators"], ["event_planner", "Event Planners"]].map(([k, label]) => (
              <button key={k} type="button" onClick={() => setProviderTab(k)}
                className={`rounded-full border px-4 py-1.5 text-sm font-medium ${providerTab === k ? "bg-purple-600 text-white border-purple-600" : "bg-white text-gray-700"}`}>
                {label}
              </button>
            ))}
          </div>

          {loading ? (
            <LoadingSpinner message="Loading top providers..." />
          ) : topProviders.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-gray-500">
                <p>No verified providers available yet</p>
                <Button 
                  variant="link" 
                  className="mt-2"
                  onClick={() => navigate("/user/providers")}
                >
                  Browse All Providers
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid sm:grid-cols-3 gap-4">
              {topProviders.map((provider) => (
                <Card
                  key={provider.user_id}
                  className="cursor-pointer hover:shadow-lg transition-all min-w-0 overflow-hidden"
                  onClick={() => navigate(`/providers/${provider.user_id}`)}
                >
                  {isBiz(provider) && provider.workspace_photos?.length > 0 && (
                    <div className="relative h-32 bg-gray-100" data-testid="home-card-cover">
                      <img src={provider.workspace_photos[0]} alt="Shop" loading="lazy" className="h-full w-full object-cover" />
                      {provider.workspace_photos.length > 1 && (
                        <span className="absolute bottom-2 right-2 bg-black/60 text-white text-xs rounded-full px-2 py-0.5">+{provider.workspace_photos.length - 1} photos</span>
                      )}
                    </div>
                  )}
                  <CardContent className="p-4 sm:p-6">
                    <ProviderBadges provider={provider} className="mb-2" />
                    <div className="flex items-center gap-3 mb-3">
                      <PersonAvatar
                        id={provider.user_id}
                        src={avatarOf(provider)}
                        name={provider.user_name || provider.business_name}
                        size={52}
                      />
                      <div className="min-w-0 flex-1">
                        <h4 className="font-semibold text-lg mb-1 flex flex-wrap items-center gap-x-1 gap-y-1 min-w-0">
                          <span className="break-words min-w-0">{provider.user_name || "Provider"}</span>
                          <PersonVerified id={provider.user_id} verified={provider.is_verified} size={18} />
                          <ProBadge pro={provider.is_pro} />
                          <CertifiedBadge certified={provider.is_certified} />
                          <LevelBadge level={provider.growth_level} />
                        </h4>
                        <div className="flex items-center gap-1">
                          {provider.is_premium && (
                            <Star className="h-3 w-3 text-amber-500 fill-amber-500" />
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs text-gray-500">From</p>
                        <p className="text-2xl font-bold text-purple-600">
                          {CURRENCY}{Number(provider.starting_price ?? provider.hourly_rate ?? 0).toLocaleString()}
                          <span className="text-sm text-gray-600">/session</span>
                        </p>
                      </div>
                      {provider.rating > 0 && (
                        <div className="flex items-center gap-1">
                          <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                          <span className="text-sm font-medium">{Number(provider.rating).toFixed(1)}</span>
                        </div>
                      )}
                    </div>
                    {provider.primary_service && (
                      <p className="text-sm text-purple-600 mt-1 break-words">{provider.primary_service}</p>
                    )}
                    {locationOf(provider) && (
                      <p className="text-xs text-gray-500 mt-2 break-words">
                        📍 {provider.area_name || locationOf(provider)}
                      </p>
                    )}
                    {provider.services && provider.services.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {provider.services.slice(0, 3).map((svc) => (
                          <span key={svc.sub_service_id || svc.id} className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                            {svc.sub_service_name || svc.service_name}
                          </span>
                        ))}
                        {provider.active_service_count > 3 && (
                          <span className="text-xs text-gray-400">+{provider.active_service_count - 3} more</span>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
        </div>

        <div className={`w-full ${hidden.has("feed") ? "hidden" : ""}`} style={{ order: orderOf("feed") }}>
        {/* Phase 4 - Discovery Feed Preview */}
        <div className="max-w-4xl mx-auto mt-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-pink-500" />
              Discovery Feed
            </h3>
            <Button
              variant="link"
              onClick={() => navigate("/feed")}
              size="sm"
              data-testid="home-feed-view-all"
            >
              View All →
            </Button>
          </div>

          {loadingFeed ? (
            <LoadingSpinner message="Loading feed..." />
          ) : feedPreview.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-gray-500">
                <Sparkles className="h-10 w-10 mx-auto text-gray-300 mb-2" />
                <p className="text-sm">No posts yet — be the first to discover new looks soon.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {feedPreview.map((post) => (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => navigate("/feed")}
                  className="relative aspect-square rounded-lg overflow-hidden bg-gray-100 hover:opacity-90 active:scale-95 transition"
                  data-testid={`home-feed-tile-${post.id}`}
                >
                  <img
                    src={post.image_url}
                    alt={post.caption || "Post"}
                    className="absolute inset-0 w-full h-full object-cover"
                    loading="lazy"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2 text-left">
                    <p className="text-white text-xs font-medium truncate">
                      {post.provider?.display_name || "Provider"}
                    </p>
                    <p className="text-white/80 text-[10px] flex items-center gap-1">
                      <Heart className="h-3 w-3" />
                      {post.likes_count || 0}
                      <span className="ml-auto">{timeAgoShort(post.created_at)}</span>
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
        </div>

        </div>
      </div>

      <Footer />
      <BottomNavigation />
    </div>
  );
};

export default HomeScreen;
