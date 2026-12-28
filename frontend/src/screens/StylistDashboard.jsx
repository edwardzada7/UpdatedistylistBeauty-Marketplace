import { DashboardLayoutProvider, Block, CustomizeBar } from "@/components/DashboardLayout";
import UsernameShowcase from "@/components/UsernameShowcase";
import UsernamePrompt from "@/components/UsernamePrompt";
import ProviderQueue from "@/components/ProviderQueue";
import React, { useState, useEffect, useCallback } from "react";
import ThemePicker from "@/components/ThemePicker";
import AppTour from "@/components/AppTour";
import ProviderStarterChecklist from "@/components/ProviderStarterChecklist";
import CreatorCalendar from "@/components/CreatorCalendar";
import CreatorDashboardCard from "@/components/CreatorDashboardCard";
import EventPlannerCard from "@/components/EventPlannerCard";
import { CustomRequestTile } from "@/components/CustomRequestEntry";
import SeasonBanner from "@/components/SeasonBanner";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { providerServicesAPI, providersAPI, bookingsAPI, promoAPI, growthAPI } from "@/services/api";
import { providerShopApi } from "@/services/providerShopApi";
import CertifiedBadge, { useOwnCertified } from "@/components/CertifiedBadge";
import ProBadge from "@/components/ProBadge";
import { CURRENCY } from "@/utils/constants";
import BottomNavigation, { BottomNavSpacer } from "@/components/BottomNavigation";
import LoadingSpinner from "@/components/LoadingSpinner";
import NotificationBell from "@/components/NotificationBell";
import PersonAvatar from "@/components/PersonAvatar";
import { avatarOf } from "@/utils/profile";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { 
  ArrowLeft, 
  User, 
  Wallet, 
  Calendar, 
  Settings, 
  LogOut, 
  ChevronRight,
  Sparkles,
  MapPin,
  Shield,
  Star,
  Clock,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  Share2,
  Grid3X3,
  Banknote,
  RefreshCcw,
  ArrowUpRight,
  ArrowDownLeft,
  Loader2,
  Store,
  ShoppingBag,
  Megaphone
} from "lucide-react";
import LocationChip from "@/components/LocationChip";
import EventsStrip from "@/components/EventsStrip";
import { LiveClock } from "@/components/LiveClock";

const StylistDashboard = () => {
  const navigate = useNavigate();
  const { userData, providerData, displayName, isProvider, signOut } = useAuth();
  const [isPro, setIsPro] = useState(false);
  const certified = useOwnCertified(userData?.auth_id, isProvider);
  useEffect(() => {
    promoAPI.me().then((r) => setIsPro(Boolean(r.data?.subscription))).catch(() => setIsPro(false));
  }, []);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeServices, setActiveServices] = useState([]);
  const [stats, setStats] = useState({
    totalServices: 0,
    totalEarnings: 0,
    upcomingBookings: 0,
    completedBookings: 0,
    pendingBookings: 0,
    noShowBookings: 0,
    noResponseBookings: 0
  });
  
  // Wallet/Earnings metrics from new endpoint
  const [walletMetrics, setWalletMetrics] = useState({
    available_balance: 0,
    escrow_balance: 0,
    total_balance: 0,
    total_earnings: 0,
    pending_withdrawals_total: 0,
    last_7_days_earnings: 0,
    last_30_days_earnings: 0,
    recent_transactions: []
  });
  const [metricsLoading, setMetricsLoading] = useState(true);
  const [metricsError, setMetricsError] = useState(null);

  const providerId = userData?.id;
  const authId = userData?.auth_id;
  const [orderCounts, setOrderCounts] = useState({ total: 0, todo: 0 });
  const [growth, setGrowth] = useState(null);
  useEffect(() => { growthAPI.me().then((r) => setGrowth(r.data)).catch(() => {}); }, []);
  useEffect(() => {
    if (!userData?.auth_id || !isProvider) return;
    let off = false;
    providerShopApi.getOrders(userData.auth_id).then((rows) => {
      if (off) return;
      const done = ["delivered", "completed", "cancelled", "canceled", "refunded"];
      const todo = rows.filter((o) => {
        const st = String(o.status || o.order_status || "").toLowerCase();
        return !done.includes(st) && (st === "confirmed" || String(o.payment_status || "").toLowerCase() === "paid");
      }).length;
      setOrderCounts({ total: rows.length, todo });
    }).catch(() => {});
    return () => { off = true; };
  }, [userData?.auth_id, isProvider]);

  // Load wallet/earnings metrics
  const loadWalletMetrics = useCallback(async () => {
    if (!authId) return;
    
    setMetricsLoading(true);
    setMetricsError(null);
    
    try {
      const response = await providersAPI.getDashboardMetrics(authId);
      setWalletMetrics(response.data || {
        available_balance: 0,
        escrow_balance: 0,
        total_balance: 0,
        total_earnings: 0,
        pending_withdrawals_total: 0,
        last_7_days_earnings: 0,
        last_30_days_earnings: 0,
        recent_transactions: []
      });
    } catch (error) {
      console.error("Failed to load wallet metrics:", error);
      setMetricsError("Failed to load earnings data");
    } finally {
      setMetricsLoading(false);
      setRefreshing(false);
    }
  }, [authId]);

  // Load dashboard data
  useEffect(() => {
    if (!providerId || !authId) return;

    const loadDashboardData = async () => {
      try {
        setLoading(true);

        // Load provider services
        const servicesResponse = await providerServicesAPI.getByProviderId(providerId, true);
        const services = servicesResponse.data || [];
        setActiveServices(services.filter(s => s.is_active));

        // Calculate stats
        const totalPrice = services
          .filter(s => s.is_active)
          .reduce((sum, s) => sum + (s.price || 0), 0);

        // Load booking metrics using auth_id (UUID)
        let bookingMetrics = {
          pending_count: 0,
          confirmed_count: 0,
          completed_count: 0,
          canceled_count: 0,
          no_show_count: 0,
          no_response_count: 0
        };
        
        try {
          const metricsResponse = await bookingsAPI.getProviderMetrics(authId);
          bookingMetrics = metricsResponse.data || bookingMetrics;
        } catch (e) {
          console.error("Failed to load booking metrics:", e);
        }

        setStats({
          totalServices: services.filter(s => s.is_active).length,
          totalEarnings: totalPrice,
          pendingBookings: bookingMetrics.pending_count || 0,
          upcomingBookings: (bookingMetrics.pending_count || 0) + (bookingMetrics.confirmed_count || 0),
          completedBookings: bookingMetrics.completed_count || 0,
          noShowBookings: bookingMetrics.no_show_count || 0,
          noResponseBookings: bookingMetrics.no_response_count || 0
        });

      } catch (error) {
        console.error("Failed to load dashboard:", error);
      } finally {
        setLoading(false);
      }
    };

    loadDashboardData();
    loadWalletMetrics();
  }, [providerId, authId, loadWalletMetrics]);

  const handleRefreshMetrics = () => {
    setRefreshing(true);
    loadWalletMetrics();
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      toast.success("Logged out successfully");
      navigate("/login", { replace: true });
    } catch (error) {
      console.error("Sign out error:", error);
      toast.error("Failed to log out");
    }
  };

  const handleShareProfile = () => {
    const profileUrl = `${window.location.origin}/providers/${providerId}`;
    navigator.clipboard.writeText(profileUrl);
    toast.success("Profile link copied to clipboard!");
  };

  if (!isProvider) {
    return (
      <div className="min-h-screen bg-gray-50 pb-20 md:pb-4">
        <div className="p-6 text-center">
          <h2 className="text-xl font-semibold text-gray-800 mb-2">Provider Access Only</h2>
          <p className="text-gray-600">You need to be registered as a provider to access this dashboard.</p>
          <Button onClick={() => navigate("/user/home")} className="mt-4">
            Go to Home
          </Button>
        </div>
        <BottomNavigation />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 pb-20 md:pb-4">
        <LoadingSpinner fullScreen message="Loading your dashboard..." />
        <BottomNavigation />
      </div>
    );
  }

  // Get primary service (first active service)
  const primaryService = activeServices[0];

  return (
    <div className="min-h-screen bg-gray-50 pb-24 md:pb-4">
      <AppTour authId={userData?.auth_id} isProvider isCreator={providerData?.provider_type === "creator"} isEventPlanner={providerData?.provider_type === "event_planner"} />
      {/* Header */}
      <div className="bg-gradient-to-r from-purple-600 to-indigo-600 text-white">
        <div className="p-4 flex items-center justify-between">
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={() => navigate(-1)}
            className="text-white hover:bg-white/20"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0">
          <h1 className="text-lg font-semibold flex items-center gap-2">
            {providerData?.provider_type === "creator" ? "Creator Dashboard" : providerData?.provider_type === "event_planner" ? "Event Planner Dashboard" : "Stylist Dashboard"}
            <span className="text-[10px] font-bold uppercase tracking-wide rounded-full px-2 py-0.5 bg-white/25">
              {providerData?.provider_type === "creator" ? "Creator" : providerData?.provider_type === "event_planner" ? "Event Planner" : (providerData?.provider_type === "business" || userData?.account_type === "business") ? "Business" : "Independent Professional"}
            </span>
          </h1>
          <LiveClock className="block text-[11px] text-white/85" />
          </div>
          <div className="flex items-center gap-1">
            <NotificationBell className="text-white hover:bg-white/20" />
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={() => navigate("/profile")}
              className="text-white hover:bg-white/20"
            >
              <Settings className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Profile Section */}
        <div className="px-6 pb-6">
          <div className="flex items-center gap-4">
            <PersonAvatar id={userData?.id} authId={userData?.auth_id} src={avatarOf(providerData) || avatarOf(userData)} name={displayName} size={80} className="ring-2 ring-white/40" self />
            <div className="flex-1">
              <h2 className="text-2xl font-bold">{displayName} <ProBadge pro={isPro} size="md" /> <CertifiedBadge certified={certified} size="md" /></h2>
              <div className="mt-1"><LocationChip areaId={userData?.area_id} address={userData?.location_address} tone="light" /></div>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                {providerData?.is_verified && (
                  <Badge className="bg-green-500/20 text-green-100 border-green-300/30">
                    <Shield className="h-3 w-3 mr-1" />
                    Verified
                  </Badge>
                )}
                {providerData?.is_premium && (
                  <Badge className="bg-amber-500/20 text-amber-100 border-amber-300/30">
                    <Star className="h-3 w-3 mr-1" />
                    Premium
                  </Badge>
                )}
                {primaryService && (
                  <Badge className="bg-white/20 text-white border-white/30">
                    <Sparkles className="h-3 w-3 mr-1" />
                    {primaryService.sub_service_name}
                  </Badge>
                )}
              </div>
              {providerData?.location && !userData?.location_address && !userData?.area_id && (
                <p className="text-purple-100 text-sm mt-2 flex items-center gap-1">
                  <MapPin className="h-3 w-3" />
                  {providerData.location}
                </p>
              )}
            </div>
          </div>

          {/* Share Profile Button */}
          <Button 
            onClick={handleShareProfile}
            variant="outline"
            className="w-full mt-4 bg-white/10 border-white/30 text-white hover:bg-white/20"
          >
            <Share2 className="h-4 w-4 mr-2" />
            Share Booking Link
          </Button>
        </div>
      </div>

      <div className="pb-6"><SeasonBanner /></div>

      {/* Stats Cards */}
      <div className="px-4 -mt-4">
        <div className="grid grid-cols-3 gap-3">
          <Card className="bg-white shadow-lg">
            <CardContent className="p-3 text-center">
              <p className="text-xs text-gray-500">Active Services</p>
              <p className="text-xl sm:text-2xl font-bold text-purple-600">{stats.totalServices}</p>
            </CardContent>
          </Card>
          <Card className="bg-white shadow-lg">
            <CardContent className="p-3 text-center">
              <p className="text-xs text-gray-500">Total Earned</p>
              <p className="text-base sm:text-2xl font-bold text-green-600 whitespace-nowrap">
                {CURRENCY}{(walletMetrics.total_earnings || 0).toLocaleString()}
              </p>
            </CardContent>
          </Card>
          <Card className="bg-white shadow-lg">
            <CardContent className="p-3 text-center">
              <p className="text-xs text-gray-500">Available</p>
              <p className="text-base sm:text-2xl font-bold text-blue-600 whitespace-nowrap">
                {CURRENCY}{(walletMetrics.available_balance || 0).toLocaleString()}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Main Content */}
      <DashboardLayoutProvider>
      <div className="p-4 flex flex-col gap-4">
        <UsernamePrompt />
        <UsernameShowcase displayName={displayName || userData?.name || "You"} />
        <CustomizeBar />
        {/* Wallet & Earnings Section - Enhanced */}
        <Block id="queue"><ProviderQueue /></Block>

        <Block id="events"><EventsStrip /></Block>

        <Block id="wallet">
        <Card className="border-blue-200 bg-gradient-to-br from-blue-50 to-indigo-50">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg flex items-center gap-2">
                <Wallet className="h-5 w-5 text-blue-600" />
                Wallet & Earnings
              </CardTitle>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleRefreshMetrics}
                disabled={refreshing || metricsLoading}
                className="h-8 w-8"
              >
                <RefreshCcw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {metricsLoading ? (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              </div>
            ) : metricsError ? (
              <div className="text-center py-4">
                <AlertCircle className="h-8 w-8 text-red-400 mx-auto mb-2" />
                <p className="text-sm text-gray-600">{metricsError}</p>
                <Button variant="outline" size="sm" onClick={handleRefreshMetrics} className="mt-2">
                  Retry
                </Button>
              </div>
            ) : (
              <>
                {/* Balance Cards */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="p-3 bg-white rounded-lg text-center shadow-sm">
                    <p className="text-xs text-gray-500">Available</p>
                    <p className="text-base sm:text-lg font-bold text-green-600 whitespace-nowrap">
                      {CURRENCY}{(walletMetrics.available_balance || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="p-3 bg-white rounded-lg text-center shadow-sm">
                    <p className="text-xs text-gray-500">In Escrow</p>
                    <p className="text-base sm:text-lg font-bold text-amber-600 whitespace-nowrap">
                      {CURRENCY}{(walletMetrics.escrow_balance || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="p-3 bg-white rounded-lg text-center shadow-sm">
                    <p className="text-xs text-gray-500">Total Balance</p>
                    <p className="text-base sm:text-lg font-bold text-blue-600 whitespace-nowrap">
                      {CURRENCY}{(walletMetrics.total_balance || 0).toLocaleString()}
                    </p>
                  </div>
                </div>

                {/* Earnings Summary */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="p-3 bg-gradient-to-br from-green-50 to-emerald-50 rounded-lg text-center">
                    <p className="text-xs text-gray-500">Earned All Time</p>
                    <p className="text-sm font-bold text-green-700">
                      {CURRENCY}{(walletMetrics.total_earnings || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="p-3 bg-gradient-to-br from-purple-50 to-indigo-50 rounded-lg text-center">
                    <p className="text-xs text-gray-500">Last 7 Days</p>
                    <p className="text-sm font-bold text-purple-700">
                      {CURRENCY}{(walletMetrics.last_7_days_earnings || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="p-3 bg-gradient-to-br from-blue-50 to-cyan-50 rounded-lg text-center">
                    <p className="text-xs text-gray-500">Last 30 Days</p>
                    <p className="text-sm font-bold text-blue-700">
                      {CURRENCY}{(walletMetrics.last_30_days_earnings || 0).toLocaleString()}
                    </p>
                  </div>
                </div>

                {(walletMetrics.other_credits_total || 0) > 0 && (
                  <p className="text-xs text-gray-500 px-1" data-testid="wallet-other-credits-note">
                    Earnings only count payments from completed bookings. Your balance also includes {CURRENCY}{walletMetrics.other_credits_total.toLocaleString()} from top-ups, refunds or adjustments.
                  </p>
                )}

                {/* Pending Withdrawals */}
                {walletMetrics.pending_withdrawals_total > 0 && (
                  <div className="flex items-center justify-between p-3 bg-amber-50 rounded-lg">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-amber-600" />
                      <span className="text-sm text-amber-800">Pending Withdrawals</span>
                    </div>
                    <span className="font-semibold text-amber-700">
                      {CURRENCY}{walletMetrics.pending_withdrawals_total.toLocaleString()}
                    </span>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex gap-2">
                  <Button 
                    className="flex-1 bg-blue-600 hover:bg-blue-700"
                    onClick={() => navigate("/wallet")}
                  >
                    <Banknote className="h-4 w-4 mr-2" />
                    Withdraw
                  </Button>
                  <Button 
                    variant="outline"
                    className="flex-1"
                    onClick={() => navigate("/wallet")}
                  >
                    <TrendingUp className="h-4 w-4 mr-2" />
                    View All
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        </Block>

        <Block id="transactions">
        {/* Recent Transactions */}
        {!metricsLoading && !metricsError && walletMetrics.recent_transactions?.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-gray-600" />
                  Recent Transactions
                </CardTitle>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => navigate("/wallet")}
                  className="text-xs text-blue-600"
                >
                  View All <ChevronRight className="h-3 w-3 ml-1" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {walletMetrics.recent_transactions.slice(0, 5).map((tx, idx) => (
                <div 
                  key={tx.id || idx}
                  className="flex items-center justify-between p-2 bg-gray-50 rounded-lg"
                >
                  <div className="flex items-center gap-2">
                    <div className={`p-1.5 rounded-full ${
                      tx.direction === "credit" 
                        ? "bg-green-100 text-green-600" 
                        : "bg-red-100 text-red-600"
                    }`}>
                      {tx.direction === "credit" 
                        ? <ArrowDownLeft className="h-3 w-3" />
                        : <ArrowUpRight className="h-3 w-3" />
                      }
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-800 truncate max-w-[150px]">
                        {tx.description || tx.type || "Transaction"}
                      </p>
                      <p className="text-xs text-gray-400">
                        {tx.created_at ? new Date(tx.created_at).toLocaleDateString("en-NG", {
                          month: "short",
                          day: "numeric"
                        }) : "-"}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-semibold ${
                      tx.direction === "credit" ? "text-green-600" : "text-red-600"
                    }`}>
                      {tx.direction === "credit" ? "+" : "-"}{CURRENCY}{(tx.amount || 0).toLocaleString()}
                    </p>
                    <Badge 
                      variant="secondary" 
                      className={`text-xs px-1.5 py-0 ${
                        tx.status === "completed" 
                          ? "bg-green-100 text-green-700" 
                          : tx.status === "pending"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {tx.status || "done"}
                    </Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        </Block>

        <Block id="services">
        {/* My Services Section */}
        <Card 
          className="cursor-pointer hover:shadow-md transition-all border-purple-200 bg-purple-50/50"
          onClick={() => navigate("/provider/services")}
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-purple-100 rounded-full flex items-center justify-center">
                  <Grid3X3 className="h-6 w-6 text-purple-600" />
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900">My Services</h3>
                  <p className="text-sm text-gray-500">{stats.totalServices} active services</p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-gray-400" />
            </div>
            
            {/* Active Services Preview */}
            {activeServices.length > 0 && (
              <div className="mt-3 space-y-2">
                {activeServices.slice(0, 3).map((service, index) => (
                  <div 
                    key={service.id || index}
                    className="flex items-center justify-between p-2 bg-white rounded-lg"
                  >
                    <span className="text-sm text-gray-700">{service.sub_service_name}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-purple-600">
                        {CURRENCY}{service.price?.toLocaleString()}
                      </span>
                      <span className="text-xs text-gray-400">
                        {service.duration_minutes}min
                      </span>
                    </div>
                  </div>
                ))}
                {activeServices.length > 3 && (
                  <p className="text-xs text-purple-600 text-center">
                    +{activeServices.length - 3} more services
                  </p>
                )}
              </div>
            )}
            
            {activeServices.length === 0 && (
              <p className="mt-3 text-sm text-gray-500 text-center py-2">
                No services added yet. Tap to add your services.
              </p>
            )}
          </CardContent>
        </Card>

        </Block>

        <Block id="availability">
        {/* Availability Section - Phase 2.1 */}
        <Card 
          className="cursor-pointer hover:shadow-md transition-all border-indigo-200 bg-indigo-50/50"
          onClick={() => navigate("/provider/availability")}
          data-testid="availability-card"
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-indigo-100 rounded-full flex items-center justify-center">
                  <Clock className="h-6 w-6 text-indigo-600" />
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900">Availability</h3>
                  <p className="text-sm text-gray-500">Set your working hours & booking rules</p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-gray-400" />
            </div>
          </CardContent>
        </Card>

        </Block>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4" data-testid="verification-cards">
          <Card className="cursor-pointer hover:shadow-md transition-all" onClick={() => navigate("/profile/kyc")} data-testid="kyc-card">
            <CardContent className="p-4">
              <h3 className="font-semibold text-gray-900">Identity verification (KYC)</h3>
              <p className="text-sm text-gray-500">Verify who you are to get the Verified badge and withdraw earnings.</p>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:shadow-md transition-all" onClick={() => navigate("/provider/certificate")} data-testid="certificate-card">
            <CardContent className="p-4">
              <h3 className="font-semibold text-gray-900">Professional certificate</h3>
              <p className="text-sm text-gray-500">Upload a certificate to get the Certified badge and offer consultations.</p>
            </CardContent>
          </Card>
        </div>

        <CustomRequestTile />

        <Card className="cursor-pointer hover:shadow-md transition-all mb-4" onClick={() => navigate("/play")} data-testid="provider-play-card">
          <CardContent className="flex items-center gap-4 p-4">
            <div className="p-3 bg-purple-100 rounded-full"><Sparkles className="h-5 w-5 text-purple-600" /></div>
            <div>
              <h3 className="font-semibold text-gray-900">Games</h3>
              <p className="text-sm text-gray-500">iStylist Run and Match. Play while you wait for your next client.</p>
            </div>
          </CardContent>
        </Card>

        <Block id="staff">
        {/* Manage Staff Section - Phase 4 (Multi-Staff) */}
        {(providerData?.provider_type === "business" || userData?.account_type === "business") && (
          <Card
            className="cursor-pointer hover:shadow-md transition-all border-amber-200 bg-amber-50/50"
            onClick={() => navigate("/provider/staff")}
            data-testid="manage-staff-card"
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-amber-100 rounded-full flex items-center justify-center">
                    <User className="h-6 w-6 text-amber-600" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900">Manage Staff</h3>
                    <p className="text-sm text-gray-500">
                      Add stylists or barbers who work at your salon
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-gray-400" />
              </div>
            </CardContent>
          </Card>
        )}

        </Block>

        <Block id="feed">
        {/* Discovery Feed / Portfolio - Phase 4 (Social Feed) */}
        <Card
          className="cursor-pointer hover:shadow-md transition-all border-pink-200 bg-pink-50/50"
          onClick={() => navigate("/feed")}
          data-testid="manage-feed-card"
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-pink-100 rounded-full flex items-center justify-center">
                  <Sparkles className="h-6 w-6 text-pink-600" />
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900">Portfolio & Feed</h3>
                  <p className="text-sm text-gray-500">
                    Post photos of your work to attract bookings
                  </p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-gray-400" />
            </div>
          </CardContent>
        </Card>

        </Block>

        <Block id="promote">
        {/* Promote and Pro plan */}
        <Card
          className="cursor-pointer hover:shadow-md transition-all border-amber-200 bg-amber-50/50"
          onClick={() => navigate("/provider/promote")}
          data-testid="provider-promote-card"
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 shrink-0 bg-amber-100 rounded-full flex items-center justify-center">
                  <Megaphone className="h-6 w-6 text-amber-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-gray-900">Promote &amp; Plan</h3>
                  <p className="text-sm text-gray-500">Boost your profile, services or products. Go Pro for discounts</p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-gray-400 shrink-0" />
            </div>
          </CardContent>
        </Card>

        </Block>

        <Block id="shopphotos">
        {/* Shop photos - business accounts only */}
        {(providerData?.provider_type === "business" || userData?.account_type === "business") && (
          <Card className="cursor-pointer hover:shadow-md transition-all border-sky-200 bg-sky-50/50" onClick={() => navigate("/provider/workspace")} data-testid="workspace-card">
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 shrink-0 bg-sky-100 rounded-full flex items-center justify-center"><Store className="h-6 w-6 text-sky-600" /></div>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-gray-900">Shop Photos</h3>
                    <p className="text-sm text-gray-500">Show your salon, shop or office to customers</p>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-gray-400 shrink-0" />
              </div>
            </CardContent>
          </Card>
        )}

        </Block>

        <Block id="orders">
        {/* Shop orders */}
        <Card
          className="cursor-pointer hover:shadow-md transition-all border-green-200 bg-green-50/50"
          onClick={() => navigate("/provider/shop?tab=orders")}
          data-testid="provider-orders-card"
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 shrink-0 bg-green-100 rounded-full flex items-center justify-center">
                  <ShoppingBag className="h-6 w-6 text-green-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-gray-900">Shop Orders</h3>
                  <p className="text-sm text-gray-500">{orderCounts.todo > 0 ? `${orderCounts.todo} order${orderCounts.todo > 1 ? "s" : ""} to process` : `${orderCounts.total} order${orderCounts.total === 1 ? "" : "s"} · nothing waiting`}</p>
                </div>
              </div>
              {orderCounts.todo > 0 && <span className="shrink-0 bg-red-500 text-white text-xs font-bold rounded-full min-w-6 h-6 px-2 flex items-center justify-center">{orderCounts.todo}</span>}
              <ChevronRight className="h-5 w-5 text-gray-400 shrink-0" />
            </div>
          </CardContent>
        </Card>

        </Block>

        {providerData?.provider_type === "creator" && <CreatorDashboardCard />}
        {providerData?.provider_type === "event_planner" && <EventPlannerCard />}
        {providerData?.provider_type === "creator" && <CreatorCalendar />}
        <ProviderStarterChecklist authId={userData?.auth_id} profile={growth?.profile} />

        <Card className="cursor-pointer hover:shadow-md transition-all border-pink-200 bg-pink-50/50 mb-4" onClick={() => navigate("/provider/share-kit")} data-testid="provider-share-kit-card">
          <CardContent className="p-4 flex items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-gray-900">Share &amp; Grow</h3>
              <p className="text-sm text-gray-500">Your profile link, QR code and ready-made captions</p>
            </div>
            <ChevronRight className="h-5 w-5 text-gray-400 shrink-0" />
          </CardContent>
        </Card>

        <Block id="growth">
        {/* Growth / level */}
        <Card
          className="cursor-pointer hover:shadow-md transition-all border-purple-200 bg-purple-50/50"
          onClick={() => navigate("/provider/growth")}
          data-testid="provider-growth-card"
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-gray-900">{growth?.level_info ? `${growth.level_info.emoji} ${growth.level_info.name} provider` : "Your growth"}</h3>
                <p className="text-sm text-gray-500">
                  {growth
                    ? growth.next_info ? `${growth.growth.progress_pct}% of the way to ${growth.next_info.name} · profile ${growth.profile.percent}% complete` : "You're at the top level"
                    : "See your level, badges and profile progress"}
                </p>
                {growth?.next_info && (
                  <div className="mt-2 h-2 w-full rounded-full bg-purple-100 overflow-hidden"><div className="h-full rounded-full bg-purple-500" style={{ width: `${Math.max(3, growth.growth.progress_pct)}%` }} /></div>
                )}
              </div>
              <ChevronRight className="h-5 w-5 text-gray-400 shrink-0" />
            </div>
          </CardContent>
        </Card>

        </Block>

        <Block id="shop">
        {/* Provider shop */}
        <Card
          className="cursor-pointer hover:shadow-md transition-all border-indigo-200 bg-indigo-50/50"
          onClick={() => navigate("/provider/shop")}
          data-testid="provider-shop-card"
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 shrink-0 bg-indigo-100 rounded-full flex items-center justify-center">
                  <Store className="h-6 w-6 text-indigo-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-gray-900">My Shop</h3>
                  <p className="text-sm text-gray-500">Sell products, restock from iStylist and track orders</p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-gray-400 shrink-0" />
            </div>
          </CardContent>
        </Card>

        </Block>

        <Block id="myevents">
        {/* Provider events */}
        <Card
          className="cursor-pointer hover:shadow-md transition-all border-purple-200 bg-purple-50/50"
          onClick={() => navigate("/provider/events")}
          data-testid="provider-events-card"
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 shrink-0 bg-purple-100 rounded-full flex items-center justify-center">
                  <Calendar className="h-6 w-6 text-purple-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-gray-900">My Events</h3>
                  <p className="text-sm text-gray-500">Post events, sell tickets and promote them</p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-gray-400 shrink-0" />
            </div>
          </CardContent>
        </Card>

        </Block>

        <Block id="bookings">
        {/* Bookings Section */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-lg flex items-center gap-2">
              <Calendar className="h-5 w-5 text-gray-600" />
              Bookings
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* Upcoming Bookings */}
            <div 
              className="flex items-center justify-between p-3 bg-green-50 rounded-lg cursor-pointer hover:bg-green-100 transition"
              onClick={() => navigate("/provider/bookings")}
              data-testid="upcoming-bookings-card"
            >
              <div className="flex items-center gap-3">
                <Clock className="h-5 w-5 text-green-600" />
                <div>
                  <p className="font-medium text-gray-900">Upcoming</p>
                  <p className="text-xs text-gray-500">Scheduled appointments</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="bg-green-100 text-green-700">
                  {stats.upcomingBookings}
                </Badge>
                <ChevronRight className="h-4 w-4 text-gray-400" />
              </div>
            </div>

            {/* Pending Confirmations */}
            <div 
              className="flex items-center justify-between p-3 bg-yellow-50 rounded-lg cursor-pointer hover:bg-yellow-100 transition"
              onClick={() => navigate("/provider/bookings")}
              data-testid="pending-bookings-card"
            >
              <div className="flex items-center gap-3">
                <AlertCircle className="h-5 w-5 text-yellow-600" />
                <div>
                  <p className="font-medium text-gray-900">Pending</p>
                  <p className="text-xs text-gray-500">Awaiting confirmation</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="bg-yellow-100 text-yellow-700">
                  {stats.pendingBookings}
                </Badge>
                <ChevronRight className="h-4 w-4 text-gray-400" />
              </div>
            </div>

            {/* Completed Bookings */}
            <div 
              className="flex items-center justify-between p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100 transition"
              onClick={() => navigate("/provider/bookings")}
              data-testid="completed-bookings-card"
            >
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-5 w-5 text-gray-600" />
                <div>
                  <p className="font-medium text-gray-900">Completed</p>
                  <p className="text-xs text-gray-500">Past appointments</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">
                  {stats.completedBookings}
                </Badge>
                <ChevronRight className="h-4 w-4 text-gray-400" />
              </div>
            </div>

            {/* No-show / No response */}
            <div
              className="flex items-center justify-between p-3 bg-red-50 rounded-lg cursor-pointer hover:bg-red-100 transition"
              onClick={() => navigate("/provider/bookings")}
              data-testid="noshow-bookings-card"
            >
              <div className="flex items-center gap-3">
                <AlertCircle className="h-5 w-5 text-red-600" />
                <div>
                  <p className="font-medium text-gray-900">No-show</p>
                  <p className="text-xs text-gray-500">Missed or reported sessions</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="bg-red-100 text-red-700">{stats.noShowBookings}</Badge>
                <ChevronRight className="h-4 w-4 text-gray-400" />
              </div>
            </div>

            <div
              className="flex items-center justify-between p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100 transition"
              onClick={() => navigate("/provider/bookings")}
              data-testid="noresponse-bookings-card"
            >
              <div className="flex items-center gap-3">
                <Clock className="h-5 w-5 text-gray-600" />
                <div>
                  <p className="font-medium text-gray-900">No response</p>
                  <p className="text-xs text-gray-500">Requests not answered in time</p>
                </div>
              </div>
              <Badge variant="secondary">{stats.noResponseBookings}</Badge>
            </div>
          </CardContent>
        </Card>

        </Block>

        <Block id="stats">
        {/* Quick Stats (Future Ready) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-lg flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-gray-600" />
              Performance Overview
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-purple-50 rounded-lg text-center">
                <p className="text-2xl font-bold text-purple-600">{stats.totalServices}</p>
                <p className="text-xs text-gray-500">Active Services</p>
              </div>
              <div className="p-3 bg-green-50 rounded-lg text-center">
                <p className="text-2xl font-bold text-green-600">
                  {CURRENCY}{(walletMetrics.total_earnings || 0).toLocaleString()}
                </p>
                <p className="text-xs text-gray-500">Total Earnings</p>
              </div>
              <div className="p-3 bg-blue-50 rounded-lg text-center">
                <p className="text-2xl font-bold text-blue-600">{stats.upcomingBookings}</p>
                <p className="text-xs text-gray-500">Upcoming</p>
              </div>
              <div className="p-3 bg-amber-50 rounded-lg text-center">
                <p className="text-2xl font-bold text-amber-600">{stats.completedBookings}</p>
                <p className="text-xs text-gray-500">Completed</p>
              </div>
              <div className="p-3 bg-red-50 rounded-lg text-center">
                <p className="text-2xl font-bold text-red-600">{stats.noShowBookings}</p>
                <p className="text-xs text-gray-500">No-shows</p>
              </div>
              <div className="p-3 bg-gray-50 rounded-lg text-center">
                <p className="text-2xl font-bold text-gray-600">{stats.noResponseBookings}</p>
                <p className="text-xs text-gray-500">No response</p>
              </div>
            </div>
          </CardContent>
        </Card>

        </Block>

        <div style={{ order: 9999 }}>
        {/* Settings & Logout */}
        <Card>
          <CardContent className="p-4 space-y-3">
            <ThemePicker />
            {/* Profile Settings */}
            <div 
              className="flex items-center justify-between p-3 hover:bg-gray-50 rounded-lg cursor-pointer transition"
              onClick={() => navigate("/profile")}
            >
              <div className="flex items-center gap-3">
                <User className="h-5 w-5 text-gray-600" />
                <span className="font-medium">Profile Settings</span>
              </div>
              <ChevronRight className="h-4 w-4 text-gray-400" />
            </div>

            {/* App Settings */}
            <div 
              className="flex items-center justify-between p-3 hover:bg-gray-50 rounded-lg cursor-pointer transition"
              onClick={() => toast.info("Settings coming soon!")}
            >
              <div className="flex items-center gap-3">
                <Settings className="h-5 w-5 text-gray-600" />
                <span className="font-medium">Notification Preferences</span>
              </div>
              <ChevronRight className="h-4 w-4 text-gray-400" />
            </div>

            {/* Logout */}
            <div 
              className="flex items-center justify-between p-3 hover:bg-red-50 rounded-lg cursor-pointer transition text-red-600"
              onClick={handleSignOut}
            >
              <div className="flex items-center gap-3">
                <LogOut className="h-5 w-5" />
                <span className="font-medium">Logout</span>
              </div>
            </div>
          </CardContent>
        </Card>
        </div>
      </div>
      </DashboardLayoutProvider>

      <BottomNavSpacer />
      <BottomNavigation />
    </div>
  );
};

export default StylistDashboard;
