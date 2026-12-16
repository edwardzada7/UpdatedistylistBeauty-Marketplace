import CreatorKitCard from "@/components/CreatorKitCard";
import BlockButton from "@/components/BlockButton";
import BundleItems from "@/components/BundleItems";
import UsernameTag from "@/components/UsernameTag";
import { useState, useEffect, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ArrowLeft, Star, CheckCircle2, MapPin, Calendar, Clock, Store, Home, Car, ShoppingCart, User, Loader2, ChevronLeft, ChevronRight, Wallet, AlertCircle, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import ProfileExtras from "@/components/ProfileExtras";
import { bundlesAPI, travelRatesAPI, providersAPI, bookingsAPI, paymentsAPI, walletsAPI, reviewsAPI, staffAPI, workspaceAPI, growthAPI } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import { CURRENCY } from "@/utils/constants";
import api from "@/services/api";
import EventRequestButton from "@/components/EventRequestButton";
import LoadingSpinner from "@/components/LoadingSpinner";
import EmptyState from "@/components/EmptyState";
import BottomNavigation, { BottomNavSpacer } from "@/components/BottomNavigation";
import ReportButton from "@/components/ReportButton";
import PersonAvatar, { PersonVerified } from "@/components/PersonAvatar";
import HomeVisitCard from "@/components/HomeVisitCard";
import { avatarOf, locationOf } from "@/utils/profile";
import CertifiedBadge from "@/components/CertifiedBadge";
import ProBadge from "@/components/ProBadge";
import LevelBadge from "@/components/LevelBadge";

const ProviderProfileScreen = () => {
  const navigate = useNavigate();
  const { userId } = useParams();
  const { userData, user } = useAuth();
  const [provider, setProvider] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedServices, setSelectedServices] = useState({});
  const [bundles, setBundles] = useState([]);
  const [bundleId, setBundleId] = useState(null);
  
  // Wallet state
  const [walletBalance, setWalletBalance] = useState(0);
  const [loadingWallet, setLoadingWallet] = useState(false);
  
  // Booking flow state - Phase 2.1
  const [bookingStep, setBookingStep] = useState('services'); // 'services' | 'staff' | 'datetime' | 'confirm' | 'payment'
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedSlot, setSelectedSlot] = useState('');
  const [availableSlots, setAvailableSlots] = useState([]);
  const [eventBlocked, setEventBlocked] = useState(false); // the date is taken by a paid event
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [bookingNotes, setBookingNotes] = useState('');
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [pendingBookingId, setPendingBookingId] = useState(null);
  const [travelRates, setTravelRates] = useState([]);
  const [visit, setVisit] = useState({ mode: "in_store", address: "", latitude: null, longitude: null, quote: null });
  const [processingWalletPayment, setProcessingWalletPayment] = useState(false);

  // Phase 4 - Multi-staff state (only relevant when provider has staff)
  const [staffList, setStaffList] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState(null); // null => "Any available"

  // Reviews state - Phase 3
  const [reviews, setReviews] = useState([]);
  const [reviewsStats, setReviewsStats] = useState({ avg_rating: 0, total_reviews: 0 });
  const [loadingReviews, setLoadingReviews] = useState(false);

  const [workspaceImages, setWorkspaceImages] = useState([]);
  const [growthPub, setGrowthPub] = useState(null);
  // Content Creator packages (not event coverage) take days, not a calendar slot
  const [creatorLimits, setCreatorLimits] = useState(null);
  useEffect(() => {
    if (provider?.provider_type === "creator" && provider?.auth_id) api.get(`/creator/limits/${provider.auth_id}`).then((r) => setCreatorLimits(r.data)).catch(() => setCreatorLimits(null));
  }, [provider?.provider_type, provider?.auth_id]);
  useEffect(() => { if (userId) travelRatesAPI.forProvider(userId).then((r) => setTravelRates(Array.isArray(r.data) ? r.data : [])).catch(() => setTravelRates([])); }, [userId]);
  useEffect(() => { if (userId) bundlesAPI.forProvider(userId).then((r) => setBundles(Array.isArray(r.data) ? r.data : [])).catch(() => setBundles([])); }, [userId]);
  useEffect(() => { if (userId) growthAPI.publicFor(userId).then((r) => setGrowthPub(r.data)).catch(() => {}); }, [userId]);

  // Fetch wallet balance when entering payment step
  const fetchWalletBalance = async () => {
    if (!user?.id) return;
    setLoadingWallet(true);
    try {
      const response = await walletsAPI.getMyWallet(user.id);
      setWalletBalance(response.data?.available_balance || 0);
    } catch (error) {
      console.error("Failed to fetch wallet:", error);
      setWalletBalance(0);
    } finally {
      setLoadingWallet(false);
    }
  };

  const fetchProviderReviews = useCallback(async () => {
    if (!provider) return;
    
    setLoadingReviews(true);
    try {
      // The full-profile response carries the provider's auth id (the old /users/{id} lookup is login-only now)
      const providerAuthId = provider.auth_id;
      if (providerAuthId) {
        const response = await reviewsAPI.getProviderReviews(providerAuthId, 5, 0);
        setReviews(response.data?.reviews || []);
        setReviewsStats({
          avg_rating: response.data?.avg_rating || 0,
          total_reviews: response.data?.total_reviews || 0
        });
      }
    } catch (error) {
      console.error("Failed to fetch reviews:", error);
    } finally {
      setLoadingReviews(false);
    }
  }, [provider]);

  const fetchProviderProfile = useCallback(async () => {
    try {
      const response = await providersAPI.getFullProfile(userId);
      setProvider(response.data);
    } catch (error) {
      console.error("Failed to fetch provider:", error);
      toast.error("Failed to load provider profile");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchProviderProfile();
  }, [userId, fetchProviderProfile]);

  // Phase 4 - Load staff for this provider (only relevant for business providers)
  useEffect(() => {
    if (!userId) return;
    (async () => {
      try {
        const res = await staffAPI.listForProvider(userId, false);
        setStaffList(res.data?.staff || []);
      } catch {
        setStaffList([]);
      }
    })();
  }, [userId]);

  // Staff who can't take this booking are shown greyed out and can't be picked
  const staffUnavailableReason = (s) => {
    if (s.is_active === false) return "Not available right now";
    if (s.has_schedule === false) return "No working hours set";
    const chosen = Object.keys(selectedServices || {}).filter((k) => selectedServices[k]).map(Number);
    if (chosen.length && Array.isArray(s.service_ids) && !chosen.every((id) => s.service_ids.includes(id))) return "Doesn't offer the selected service";
    return null;
  };
  useEffect(() => {
    const s = staffList.find((x) => x.id === selectedStaffId);
    if (s && staffUnavailableReason(s)) setSelectedStaffId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedServices, staffList]);

  // Fetch reviews when provider data is available
  useEffect(() => {
    if (provider?.provider_id) {
      fetchProviderReviews();
      workspaceAPI.list(provider.provider_id).then((r) => setWorkspaceImages(r.data?.images || [])).catch(() => setWorkspaceImages([]));
    }
  }, [provider?.provider_id, fetchProviderReviews]);

  // Toggle service selection
  const pickBundle = (b) => {
    if (bundleId === b.id) { setBundleId(null); setSelectedServices({}); return; }
    setBundleId(b.id);
    setSelectedServices(Object.fromEntries((b.service_ids || []).map((id) => [id, true])));
  };

  const toggleServiceSelection = (serviceId) => {
    setBundleId(null); // changing the list leaves the package
    setSelectedServices(prev => ({
      ...prev,
      [serviceId]: !prev[serviceId]
    }));
  };

  // Calculate total price and duration
  const selectedServicesList = provider?.services?.filter(s => selectedServices[s.id]) || [];
  const activeBundle = bundles.find((b) => b.id === bundleId && selectedServicesList.length === (b.service_ids || []).length);
  const totalPrice = activeBundle ? Number(activeBundle.price) : selectedServicesList.reduce((sum, s) => sum + (s.price || 0), 0);
  const totalDuration = selectedServicesList.reduce((sum, s) => sum + (s.duration_minutes || 0), 0);

  const isProject = provider?.provider_type === "creator" && selectedServicesList.length > 0 && selectedServicesList.every((s) => s.category_id === "content-creators" && s.service_id !== "event-coverage");
  const turnaround = creatorLimits?.turnaround_days || 7;
  const projectsFull = isProject && creatorLimits && creatorLimits.accepting_projects === false;

  // Home visits: the provider must set a range, and every chosen service must be offered at home
  const homeAllowed = (Number(provider?.travel_radius_km) > 0 || travelRates.length > 0) && selectedServicesList.length > 0 && selectedServicesList.every((s) => s.home_service);
  const isHome = homeAllowed && visit.mode === "home";
  const travelFee = isHome && visit.rate ? Number(visit.rate.fee || 0) : isHome && visit.quote?.available ? Number(visit.quote.travel_fee || 0) : 0;
  const payableTotal = totalPrice + travelFee;
  const homeAddress = (visit.address || visit.resolved || "").trim();
  const homeBlocked = isHome && !((visit.rate || visit.quote?.available) && homeAddress);

  // Fetch available slots when date changes (Phase 4: staff-scoped if a staff is picked)
  const fetchAvailableSlots = async (date) => {
    if (!date || totalDuration <= 0) return;

    setLoadingSlots(true);
    setAvailableSlots([]);
    setEventBlocked(false);
    setSelectedSlot('');

    try {
      let response;
      if (selectedStaffId) {
        response = await staffAPI.getStaffSlots(selectedStaffId, date, totalDuration);
      } else {
        response = await providersAPI.getAvailableSlots(userId, date, totalDuration);
      }
      setAvailableSlots(response.data?.slots || []);
      setEventBlocked(response.data?.blocked_reason === "event");
    } catch (error) {
      console.error("Failed to fetch slots:", error);
      toast.error("Failed to load available times");
    } finally {
      setLoadingSlots(false);
    }
  };

  // Open times of each staff member on the chosen date, so staff who are booked at the chosen time can be greyed out
  const [staffDaySlots, setStaffDaySlots] = useState({});
  useEffect(() => {
    if (bookingStep !== 'datetime' || !selectedDate || totalDuration <= 0 || staffList.length === 0) return undefined;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        staffList.filter((s) => !staffUnavailableReason(s)).map(async (s) => {
          try {
            const r = await staffAPI.getStaffSlots(s.id, selectedDate, totalDuration);
            return [s.id, r.data?.slots || []];
          } catch {
            return [s.id, null]; // unknown: don't grey out
          }
        })
      );
      if (!cancelled) setStaffDaySlots(Object.fromEntries(entries));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingStep, selectedDate, totalDuration, staffList]);

  const staffTimeReason = (s) => {
    const base = staffUnavailableReason(s);
    if (base) return base;
    const slots = staffDaySlots[s.id];
    if (!Array.isArray(slots)) return null;
    if (selectedSlot && !slots.includes(selectedSlot)) return `Booked at ${selectedSlot}`;
    if (!selectedSlot && slots.length === 0) return "Fully booked on this date";
    return null;
  };

  // Changing staff on the time step keeps the chosen time when that person is free at it
  const chooseStaffAtTime = async (staffId) => {
    setSelectedStaffId(staffId);
    if (!selectedDate || totalDuration <= 0) return;
    setLoadingSlots(true);
    try {
      const response = staffId
        ? await staffAPI.getStaffSlots(staffId, selectedDate, totalDuration)
        : await providersAPI.getAvailableSlots(userId, selectedDate, totalDuration);
      const slots = response.data?.slots || [];
      setAvailableSlots(slots);
      if (selectedSlot && !slots.includes(selectedSlot)) setSelectedSlot('');
    } catch {
      toast.error("Failed to load available times");
    } finally {
      setLoadingSlots(false);
    }
  };

  // Handle date selection
  const handleDateChange = (date) => {
    setSelectedDate(date);
    setSelectedSlot('');
    if (date && !isProject) {
      fetchAvailableSlots(date);
    }
  };

  // Proceed to next step after services. If provider has staff, route through staff picker first.
  const handleProceedToDateTime = () => {
    if (selectedServicesList.length === 0) {
      toast.error("Please select at least one service");
      return;
    }
    if (staffList.length > 0) {
      setBookingStep('staff');
    } else {
      setBookingStep('datetime');
    }
  };

  // From staff step → datetime
  const handleProceedFromStaff = () => {
    setBookingStep('datetime');
  };

  // Go back to services
  const handleBackToServices = () => {
    setBookingStep('services');
    setSelectedDate('');
    setSelectedSlot('');
    setAvailableSlots([]);
    setPendingBookingId(null);
  };

  // From datetime back to staff (or services if no staff)
  const handleBackFromDateTime = () => {
    if (staffList.length > 0) {
      setBookingStep('staff');
    } else {
      handleBackToServices();
    }
  };

  // Go back to datetime from payment
  const handleBackToDateTime = () => {
    setBookingStep('datetime');
  };

  // Create booking and proceed to payment step
  const handleConfirmBooking = async () => {
    if (isProject ? !selectedDate : !selectedSlot) {
      toast.error(isProject ? "Please pick the date you need it by" : "Please select a time slot");
      return;
    }
    if (projectsFull) {
      toast.error("This creator is fully booked with projects right now");
      return;
    }
    if (homeBlocked) {
      toast.error(homeAddress ? "Check that the provider can reach your location" : "Add your address for the home visit");
      return;
    }
    
    setSubmittingBooking(true);
    
    try {
      // Create booking with pending_payment status
      const bookingData = {
        provider_id: parseInt(userId),
        customer_id: userData?.id,
        customer_auth_id: userData?.auth_id,
        booking_date: selectedDate,
        ...(isProject ? {} : { booking_time: selectedSlot }),
        service_ids: selectedServicesList.map(s => s.id),
        ...(activeBundle ? { bundle_id: activeBundle.id } : {}),
        service_duration_minutes: totalDuration,
        notes: bookingNotes || null,
        status: "pending_payment",
        // Phase 4 - Multi-staff: include if user picked a specific staff member
        ...(selectedStaffId ? { staff_id: selectedStaffId } : {}),
        ...(isHome ? (visit.rate ? { service_mode: "home", customer_address: homeAddress, travel_rate_id: visit.rate.id } : { service_mode: "home", customer_address: homeAddress, customer_latitude: visit.latitude, customer_longitude: visit.longitude }) : {}),
      };
      
      const bookingResponse = await bookingsAPI.create(bookingData);
      const newBookingId = bookingResponse.data?.id;
      
      if (!newBookingId) {
        throw new Error("Booking created but no ID returned");
      }
      
      setPendingBookingId(newBookingId);
      
      // Fetch wallet balance and proceed to payment step
      await fetchWalletBalance();
      setBookingStep('payment');
      
      toast.success("Booking created!", {
        description: "Please complete payment to confirm."
      });
      
    } catch (error) {
      console.error("Booking failed:", error);
      
      // Handle 409 conflict
      if (error.response?.status === 409) {
        toast.error("That time is no longer available. Please choose another slot.");
        fetchAvailableSlots(selectedDate);
      } else {
        toast.error(error.response?.data?.detail || "Failed to create booking. Please try again.");
      }
    } finally {
      setSubmittingBooking(false);
    }
  };

  // Pay with wallet balance
  const handlePayWithWallet = async () => {
    if (!pendingBookingId || !userData?.auth_id) {
      toast.error("Booking information missing. Please try again.");
      return;
    }
    
    setProcessingWalletPayment(true);
    
    try {
      const response = await paymentsAPI.payWithWallet(pendingBookingId, userData.auth_id);
      
      if (response.data.status === "success") {
        toast.success("Payment successful!", {
          description: "Your booking has been confirmed."
        });
        
        // Reset state and navigate to bookings
        setSelectedServices({});
        setBookingStep('services');
        setSelectedDate('');
        setSelectedSlot('');
        setBookingNotes('');
        setPendingBookingId(null);
        setSelectedStaffId(null);
        
        navigate("/bookings");
      }
    } catch (error) {
      console.error("Wallet payment failed:", error);
      
      // Handle insufficient funds (402)
      if (error.response?.status === 402) {
        const detail = error.response.data?.detail;
        if (detail && typeof detail === 'object') {
          toast.error(`Insufficient balance. Need ${CURRENCY}${detail.needed?.toLocaleString()}, have ${CURRENCY}${detail.available?.toLocaleString()}`);
        } else {
          toast.error("Insufficient wallet balance");
        }
      } else {
        toast.error(error.response?.data?.detail || "Payment failed. Please try again.");
      }
    } finally {
      setProcessingWalletPayment(false);
    }
  };

  // Navigate to wallet top-up
  const handleTopUpWallet = () => {
    navigate("/wallet");
  };

  // Get min date (today)
  const getMinDate = () => {
    const d = new Date();
    if (isProject) d.setDate(d.getDate() + turnaround);
    return d.toISOString().split('T')[0];
  };

  // Get max date (30 days from now)
  const getMaxDate = () => {
    const date = new Date();
    date.setDate(date.getDate() + (isProject ? 120 : 30));
    return date.toISOString().split('T')[0];
  };

  if (loading) {
    return <LoadingSpinner fullScreen message="Loading provider profile..." />;
  }

  if (!provider) {
    return (
      <div className="min-h-screen bg-gray-50">
        <header className="bg-white shadow-sm border-b">
          <div className="container mx-auto px-4 py-4 flex items-center gap-4">
            <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <h1 className="text-xl font-bold">Provider Profile</h1>
          </div>
        </header>
        <div className="container mx-auto px-4 py-8">
          <EmptyState
            title="Provider not found"
            description="This provider profile doesn't exist or has been removed."
            actionLabel="Browse Providers"
            onAction={() => navigate("/user/providers", { replace: true })}
          />
        </div>
        <BottomNavigation />
      </div>
    );
  }

  const startingPrice = provider.services?.length > 0 
    ? Math.min(...provider.services.map(s => s.price || 0))
    : 0;

  // Phase 4 - Render staff picker step (only when provider has staff)
  if (bookingStep === 'staff') {
    const selectedStaff = staffList.find(s => s.id === selectedStaffId) || null;
    return (
      <div className="min-h-screen bg-gray-50">
        <header className="bg-white shadow-sm border-b">
          <div className="container mx-auto px-4 py-4 flex items-center gap-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleBackToServices}
              data-testid="back-to-services-from-staff-btn"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <h1 className="text-xl font-bold">Choose Staff</h1>
          </div>
        </header>

        <div className="container mx-auto px-4 py-6 pb-40 md:pb-32">
          <div className="max-w-lg mx-auto space-y-3" data-testid="staff-picker">
            <Card className="bg-purple-50 border-purple-200">
              <CardContent className="p-4">
                <p className="text-sm text-gray-600 mb-2">
                  Pick a staff member for your appointment or let the salon assign one.
                </p>
              </CardContent>
            </Card>

            {/* Any available option */}
            <div
              className={`p-4 rounded-lg border-2 transition-all cursor-pointer ${
                selectedStaffId === null
                  ? 'border-purple-500 bg-purple-50'
                  : 'border-gray-200 hover:border-purple-300'
              }`}
              onClick={() => setSelectedStaffId(null)}
              data-testid="staff-option-any"
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-purple-100 flex items-center justify-center">
                  <User className="h-6 w-6 text-purple-600" />
                </div>
                <div className="flex-1">
                  <h4 className="font-semibold text-gray-900">Any available staff</h4>
                  <p className="text-xs text-gray-500">The salon will assign someone</p>
                </div>
              </div>
            </div>

            {/* Individual staff cards */}
            {staffList.map((s) => {
              const why = staffUnavailableReason(s);
              return (
              <div
                key={s.id}
                aria-disabled={!!why}
                className={`p-4 rounded-lg border-2 transition-all ${
                  why
                    ? 'border-gray-200 bg-gray-100 opacity-60 cursor-not-allowed grayscale'
                    : selectedStaffId === s.id
                      ? 'border-purple-500 bg-purple-50 cursor-pointer'
                      : 'border-gray-200 hover:border-purple-300 cursor-pointer'
                }`}
                onClick={() => { if (!why) setSelectedStaffId(s.id); }}
                data-testid={`staff-option-${s.id}`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-purple-100 flex items-center justify-center overflow-hidden">
                    {s.photo_url ? (
                      <img src={s.photo_url} alt={s.name} className="w-full h-full object-cover" />
                    ) : (
                      <User className="h-6 w-6 text-purple-600" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="font-semibold text-gray-900 truncate">{s.name}</h4>
                    {(s.role || s.gender) && (
                      <p className="text-xs text-gray-500 truncate">{s.role}{s.role && s.gender ? " · " : ""}{s.gender && <span className="rounded-full bg-purple-50 px-1.5 py-0.5 font-semibold text-purple-700">{String(s.gender).charAt(0).toUpperCase() + String(s.gender).slice(1)}</span>}</p>
                    )}
                    <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                      {!s.weekly || s.weekly.length === 0
                        ? "Hours: same as business hours"
                        : `Hours: ${s.weekly.filter((d) => d.is_available).map((d) => `${["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][d.day_of_week]} ${d.start_time}-${d.end_time}`).join(", ") || "not working at the moment"}`}
                    </p>
                    {why && <p className="text-xs text-red-600 mt-0.5">{why}</p>}
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </div>

        {/* Fixed Booking Bar */}
        <div className="fixed bottom-20 md:bottom-4 left-0 right-0 bg-white border-t shadow-lg p-4 z-40">
          <div className="max-w-lg mx-auto flex items-center justify-between gap-4">
            <div>
              <p className="text-sm text-gray-600">
                {selectedStaff ? `Selected: ${selectedStaff.name}` : "Any available staff"}
              </p>
              <p className="text-xl font-bold text-purple-600">
                {CURRENCY}{totalPrice.toLocaleString()}
              </p>
            </div>
            <Button
              size="lg"
              onClick={handleProceedFromStaff}
              className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700"
              data-testid="proceed-from-staff-btn"
            >
              <Calendar className="mr-2 h-5 w-5" />
              Choose Date & Time
            </Button>
          </div>
        </div>

        <BottomNavigation />
      </div>
    );
  }

  // Render Date/Time selection step
  if (bookingStep === 'datetime') {
    return (
      <div className="min-h-screen bg-gray-50">
        <header className="bg-white shadow-sm border-b">
          <div className="container mx-auto px-4 py-4 flex items-center gap-4">
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={handleBackFromDateTime}
              data-testid="back-to-services-btn"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <h1 className="text-xl font-bold">Choose Date & Time</h1>
          </div>
        </header>

        <div className="container mx-auto px-4 py-6 pb-40 md:pb-32">
          <div className="max-w-lg mx-auto space-y-4">
            {/* Selected Services Summary */}
            <Card className="bg-purple-50 border-purple-200">
              <CardContent className="p-4">
                <p className="text-sm text-gray-600">Selected Services</p>
                <div className="mt-2 space-y-1">
                  {selectedServicesList.map(s => (
                    <div key={s.id} className="flex justify-between text-sm">
                      <span>{s.sub_service_name}</span>
                      <span className="font-medium">{CURRENCY}{s.price?.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 pt-3 border-t border-purple-200 flex justify-between">
                  <span className="font-semibold">Total</span>
                  <span className="font-bold text-purple-600">
                    {CURRENCY}{payableTotal.toLocaleString()} • {totalDuration} min
                  </span>
                </div>
              </CardContent>
            </Card>

            {homeAllowed && (
              <HomeVisitCard providerId={userId} radiusKm={provider.travel_radius_km} feePerKm={provider.travel_fee_per_km} rates={travelRates} value={visit} onChange={setVisit} />
            )}

            {/* Date Selection */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-purple-600" />
                  {isProject ? "Needed by" : "Select Date"}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {isProject && (
                  <p className="text-sm text-gray-600 mb-2" data-testid="project-turnaround">
                    Delivered in about {turnaround} days. No time slot is needed. Pick the date you need it by.
                  </p>
                )}
                {projectsFull && (
                  <p className="text-sm text-red-600 mb-2">This creator is fully booked with projects right now. Please check back soon.</p>
                )}
                <Input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  min={getMinDate()}
                  max={getMaxDate()}
                  className="w-full"
                  data-testid="date-picker"
                />
              </CardContent>
            </Card>

            {/* Staff at this time: staff already booked at the chosen time are greyed out */}
            {selectedDate && !isProject && staffList.length > 0 && (
              <Card data-testid="datetime-staff-card">
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg">Staff</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant={selectedStaffId === null ? "default" : "outline"}
                      className={selectedStaffId === null ? "bg-purple-600 hover:bg-purple-700" : ""}
                      onClick={() => chooseStaffAtTime(null)}
                    >
                      Any available
                    </Button>
                    {staffList.map((s) => {
                      const why = staffTimeReason(s);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          disabled={!!why}
                          onClick={() => chooseStaffAtTime(s.id)}
                          data-testid={`datetime-staff-${s.id}`}
                          className={`rounded-md border px-3 py-1.5 text-left text-sm ${
                            why
                              ? "cursor-not-allowed border-gray-200 bg-gray-100 text-gray-400 opacity-60 grayscale"
                              : selectedStaffId === s.id
                                ? "border-purple-600 bg-purple-600 text-white"
                                : "border-gray-300 hover:border-purple-300 hover:bg-purple-50"
                          }`}
                        >
                          <span className="font-medium">{s.name}</span>
                          {s.gender && <span className="block text-[11px] opacity-80 capitalize">{s.gender}</span>}
                          {why && <span className="block text-[11px] text-red-600">{why}</span>}
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Time Slots */}
            {selectedDate && !isProject && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg flex items-center gap-2">
                    <Clock className="h-5 w-5 text-purple-600" />
                    Select Time
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {loadingSlots ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="h-6 w-6 animate-spin text-purple-600" />
                      <span className="ml-2 text-gray-500">Loading available times...</span>
                    </div>
                  ) : availableSlots.length > 0 ? (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {availableSlots.map(slot => (
                        <Button
                          key={slot}
                          variant={selectedSlot === slot ? "default" : "outline"}
                          className={`${selectedSlot === slot 
                            ? 'bg-purple-600 hover:bg-purple-700' 
                            : 'hover:bg-purple-50 hover:border-purple-300'
                          }`}
                          onClick={() => setSelectedSlot(slot)}
                          data-testid={`slot-${slot.replace(':', '')}`}
                        >
                          {slot}
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-gray-500">
                      <Calendar className="h-12 w-12 mx-auto text-gray-300 mb-3" />
                      <p className="font-medium">{eventBlocked ? "Booked for an event" : "No available slots"}</p>
                      <p className="text-sm">{eventBlocked ? "This provider is working a private event on this date. Please pick another day." : "Try selecting a different date"}</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Notes */}
            {selectedSlot && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Additional Notes (Optional)</CardTitle>
                </CardHeader>
                <CardContent>
                  <Textarea
                    placeholder="Any special requests or notes for the provider..."
                    value={bookingNotes}
                    onChange={(e) => setBookingNotes(e.target.value)}
                    rows={3}
                    data-testid="booking-notes"
                  />
                </CardContent>
              </Card>
            )}
          </div>
        </div>

        {/* Fixed Booking Bar */}
        <div className="fixed bottom-20 md:bottom-4 left-0 right-0 bg-white border-t shadow-lg p-4 z-40">
          <div className="max-w-lg mx-auto flex items-center justify-between gap-4">
            <div>
              <p className="text-sm text-gray-600">
                {isProject
                  ? (selectedDate ? `Needed by ${selectedDate}` : "Pick the date you need it by")
                  : selectedDate && selectedSlot
                  ? `${selectedDate} at ${selectedSlot}`
                  : "Select date & time"}
              </p>
              <p className="text-xl font-bold text-purple-600">
                {CURRENCY}{payableTotal.toLocaleString()}
              </p>
              {travelFee > 0 && <p className="text-xs text-gray-500">includes {CURRENCY}{travelFee.toLocaleString()} travel</p>}
            </div>
            <Button
              size="lg"
              onClick={handleConfirmBooking}
              disabled={(isProject ? !selectedDate || projectsFull : !selectedSlot) || submittingBooking}
              className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 disabled:opacity-50"
              data-testid="confirm-booking-btn"
            >
              {submittingBooking ? (
                <>
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  Booking...
                </>
              ) : (
                <>
                  <CheckCircle2 className="mr-2 h-5 w-5" />
                  Confirm Booking
                </>
              )}
            </Button>
          </div>
        </div>

        <BottomNavigation />
      </div>
    );
  }

  // Payment step - wallet-based payment
  if (bookingStep === 'payment') {
    const insufficientFunds = walletBalance < payableTotal;
    const shortfall = payableTotal - walletBalance;
    
    return (
      <div className="min-h-screen bg-gray-50">
        <header className="bg-white shadow-sm border-b">
          <div className="container mx-auto px-4 py-4 flex items-center gap-4">
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={handleBackToDateTime}
              data-testid="back-to-datetime-btn"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <h1 className="text-xl font-bold">Complete Payment</h1>
          </div>
        </header>

        <div className="container mx-auto px-4 py-6 pb-40 md:pb-32">
          <div className="max-w-lg mx-auto space-y-4">
            {/* Booking Summary */}
            <Card className="bg-purple-50 border-purple-200">
              <CardContent className="p-4">
                <p className="text-sm text-gray-600 mb-2">Booking Summary</p>
                <div className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Provider</span>
                    <span className="font-medium">{provider.display_name || provider.name}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Date</span>
                    <span className="font-medium">{selectedDate}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Time</span>
                    <span className="font-medium">{selectedSlot}</span>
                  </div>
                </div>
                <div className="mt-3 pt-3 border-t border-purple-200">
                  {selectedServicesList.map(s => (
                    <div key={s.id} className="flex justify-between text-sm">
                      <span>{s.sub_service_name}</span>
                      <span className="font-medium">{CURRENCY}{s.price?.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
                {travelFee > 0 && (
                  <div className="flex justify-between text-sm mt-2">
                    <span>Travel fee ({visit.rate ? visit.rate.destination : `${visit.quote?.distance_km} km`})</span>
                    <span className="font-medium">{CURRENCY}{travelFee.toLocaleString()}</span>
                  </div>
                )}
                <div className="mt-3 pt-3 border-t border-purple-200 flex justify-between">
                  <span className="font-semibold">Total Amount</span>
                  <span className="font-bold text-purple-600 text-lg">
                    {CURRENCY}{payableTotal.toLocaleString()}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Wallet Balance Card */}
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Wallet className="h-5 w-5 text-purple-600" />
                    <span className="font-medium">Wallet Balance</span>
                  </div>
                  <span className={`text-xl font-bold ${insufficientFunds ? 'text-red-600' : 'text-green-600'}`}>
                    {loadingWallet ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      `${CURRENCY}${walletBalance.toLocaleString()}`
                    )}
                  </span>
                </div>
                
                {insufficientFunds && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium text-red-700">Insufficient Balance</p>
                        <p className="text-sm text-red-600">
                          You need {CURRENCY}{shortfall.toLocaleString()} more to complete this booking.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                
                {insufficientFunds ? (
                  <Button
                    className="w-full bg-purple-600 hover:bg-purple-700"
                    onClick={handleTopUpWallet}
                    data-testid="topup-wallet-btn"
                  >
                    <Wallet className="h-4 w-4 mr-2" />
                    Top Up Wallet
                  </Button>
                ) : (
                  <Button
                    className="w-full bg-green-600 hover:bg-green-700"
                    onClick={handlePayWithWallet}
                    disabled={processingWalletPayment || loadingWallet}
                    data-testid="pay-with-wallet-btn"
                  >
                    {processingWalletPayment ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Processing Payment...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4 mr-2" />
                        Pay {CURRENCY}{payableTotal.toLocaleString()} from Wallet
                      </>
                    )}
                  </Button>
                )}
              </CardContent>
            </Card>

            {/* Payment Info */}
            <div className="text-center text-sm text-gray-500 space-y-1">
              <p>Funds will be held in escrow until service is completed.</p>
              <p>You can cancel for a full refund before the provider confirms.</p>
            </div>
          </div>
        </div>

        <BottomNavigation />
      </div>
    );
  }

  // Default: Services selection step
  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white shadow-sm border-b">
        <div className="container mx-auto px-4 py-4 flex items-center gap-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(-1)}
            data-testid="back-btn"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-xl font-bold">Provider Profile</h1>
        </div>
      </header>

      {/* Content */}
      <div className="container mx-auto px-4 py-6 pb-40 md:pb-32">
        <div className="max-w-3xl mx-auto space-y-4">
          {/* Profile Card */}
          <Card data-testid="provider-profile-card">
            <CardContent className="p-6">
              {/* Avatar & Basic Info */}
              <div className="flex gap-4 mb-6">
                <PersonAvatar
                  id={provider.user_id}
                  authId={provider.auth_id}
                  src={avatarOf(provider)}
                  name={provider.display_name || provider.name}
                  size={96}
                  className="shrink-0"
                  presence
                />
                <div className="flex-1 min-w-0">
                  <h2 className="text-xl sm:text-2xl font-bold mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="break-words min-w-0">{provider.display_name || provider.name || "Provider"}</span>
                    <PersonVerified id={provider.user_id} authId={provider.auth_id} verified={provider.is_verified || provider.kyc_status === "verified"} size={22} />
                    <ProBadge pro={provider.is_pro} size="md" />
                    <CertifiedBadge certified={provider.is_certified} size="md" />
                    <LevelBadge level={growthPub?.level} size="md" />
                  </h2>
                  <UsernameTag authId={provider.auth_id} />
                  {locationOf(provider) && (
                    <p className="text-sm text-gray-600 mb-2 flex items-start gap-1 break-words" data-testid="provider-location">
                      <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                      {locationOf(provider)}
                    </p>
                  )}
                  {provider.provider_type === "creator" && (
                    <Badge variant="outline" className="mb-2 bg-pink-50 text-pink-700 border-pink-200">
                      Content Creator
                    </Badge>
                  )}
                  {provider.provider_type === "creator" && <CreatorKitCard authId={provider.auth_id} />}
                  {provider.provider_type === "business" && (
                    <Badge variant="outline" className="mb-2 bg-blue-50 text-blue-700 border-blue-200">
                      Business
                    </Badge>
                  )}
                  <div className="flex flex-wrap gap-2 mb-3">
                    {/* Phase 6 - KYC-based verified badge (uses kyc_status + account_type from backend) */}
                    {provider.kyc_status === "verified" && (
                      <Badge
                        className="bg-emerald-50 text-emerald-700 border-emerald-200"
                        data-testid="provider-kyc-verified-badge"
                      >
                        <CheckCircle2 className="h-3 w-3 mr-1" />
                        {provider.account_type === "business"
                          ? "Verified Business"
                          : "Verified Independent Professional"}
                      </Badge>
                    )}
                    {provider.is_verified && (
                      <Badge className="bg-green-50 text-green-700 border-green-200">
                        <CheckCircle2 className="h-3 w-3 mr-1" />
                        Verified
                      </Badge>
                    )}
                    {provider.is_premium && (
                      <Badge className="bg-amber-50 text-amber-700 border-amber-200">
                        <Star className="h-3 w-3 mr-1 fill-amber-700" />
                        Premium
                      </Badge>
                    )}
                    {provider.total_services > 0 && (
                      <Badge variant="secondary">
                        {provider.total_services} Services
                      </Badge>
                    )}
                  </div>
                  {/* Phase 8 - report this provider */}
                  <div className="mb-1 flex flex-wrap gap-2">
                    <ReportButton targetType="provider" targetId={provider.user_id} label="Report Provider" />
                    <BlockButton targetAuthId={provider.user_id} label="provider" />
                  </div>
                  {provider.provider_type === "event_planner" && <EventRequestButton providerUserId={userId} providerName={provider.business_name || provider.name} />}
                  {/* Show rating from reviews stats if available, otherwise from provider */}
                  {(reviewsStats.total_reviews > 0 || provider.rating > 0) && (
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1">
                        {[...Array(5)].map((_, i) => (
                          <Star
                            key={i}
                            className={`h-4 w-4 ${
                              i < Math.floor(reviewsStats.avg_rating || provider.rating)
                                ? "fill-amber-400 text-amber-400"
                                : "text-gray-300"
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-sm font-medium">
                        {(reviewsStats.avg_rating || provider.rating)?.toFixed(1)}
                      </span>
                      {reviewsStats.total_reviews > 0 && (
                        <span className="text-xs text-gray-500">
                          ({reviewsStats.total_reviews})
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Starting Price */}
              <div className="bg-purple-50 border-2 border-purple-200 rounded-lg p-4 mb-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-600 mb-1">Starting From</p>
                    <p className="text-3xl font-bold text-purple-600">
                      {CURRENCY}{startingPrice.toLocaleString()}
                    </p>
                    <p className="text-xs text-gray-500 mt-1">per session</p>
                  </div>
                  {selectedServicesList.length > 0 && (
                    <div className="text-right">
                      <p className="text-sm text-gray-600">Selected Total</p>
                      <p className="text-2xl font-bold text-green-600">
                        {CURRENCY}{totalPrice.toLocaleString()}
                      </p>
                      <p className="text-xs text-gray-500">{totalDuration} min</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Details */}
              <div className="space-y-4">
                {provider.location && (
                  <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-lg">
                    <MapPin className="h-5 w-5 text-gray-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600">Location</p>
                      <p className="font-medium">{provider.location}</p>
                    </div>
                  </div>
                )}

                {(() => {
                  const providerGender = 
                    provider?.gender || 
                    provider?.profile?.gender || 
                    provider?.provider_gender || 
                    provider?.gender_identity || 
                    "";
                  return providerGender && providerGender !== "prefer_not_to_say" ? (
                    <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-lg" data-testid="provider-gender">
                      <User className="h-5 w-5 text-gray-600 mt-0.5" />
                      <div>
                        <p className="text-sm text-gray-600">Gender</p>
                        <p className="font-medium capitalize">{providerGender}</p>
                      </div>
                    </div>
                  ) : null;
                })()}

                {provider.bio && (
                  <div className="p-3 bg-gray-50 rounded-lg">
                    <p className="text-sm text-gray-600 mb-2">About</p>
                    <p className="text-gray-800">{provider.bio}</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {growthPub?.achievements?.length > 0 && (
            <Card data-testid="provider-achievements">
              <CardHeader>
                <CardTitle className="text-lg">Achievements</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {growthPub.achievements.map((a) => (
                  <span key={a.key} className="rounded-full border border-purple-200 bg-purple-50 px-3 py-1 text-xs font-medium text-purple-800">{a.emoji} {a.title}</span>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Business shop / salon photos */}
          {workspaceImages.length > 0 && (
            <Card data-testid="workspace-gallery">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2"><Store className="h-5 w-5" />Our space</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
                  {workspaceImages.map((im, i) => (
                    <figure key={i} className="shrink-0 w-64 snap-start">
                      <img src={im.url} alt={im.caption || "Shop photo"} loading="lazy" className="h-44 w-64 rounded-xl object-cover" />
                      {im.caption && <figcaption className="text-xs text-gray-600 mt-1 break-words">{im.caption}</figcaption>}
                    </figure>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Packages */}
          {bundles.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Packages</CardTitle>
                <p className="text-sm text-gray-500">Several services together for less</p>
              </CardHeader>
              <CardContent className="space-y-3">
                {bundles.map((b) => (
                  <div key={b.id} onClick={() => pickBundle(b)} className={`p-3 border rounded-lg cursor-pointer ${bundleId === b.id ? "border-purple-500 bg-purple-50" : "hover:bg-gray-50"}`} data-testid={`bundle-${b.id}`}>
                    <div className="flex justify-between gap-2">
                      <p className="font-medium">{b.name}</p>
                      <p className="font-bold">₦{Number(b.price).toLocaleString()}</p>
                    </div>
                    {b.description && <p className="text-xs text-gray-500">{b.description}</p>}
                    <p className="text-xs text-gray-500">{(b.services || []).length} services · {b.minutes} min in total</p>
                    <BundleItems services={b.services} price={b.price} fullPrice={b.full_price} saving={b.saving} />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Active Services Card */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <ShoppingCart className="h-5 w-5" />
                Select Services
              </CardTitle>
              <p className="text-sm text-gray-500">
                Choose one or more services to book
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {provider.services?.length > 0 ? (
                provider.services.map((service) => (
                  <div
                    key={service.id}
                    className={`p-4 rounded-lg border-2 transition-all cursor-pointer ${
                      selectedServices[service.id]
                        ? 'border-purple-500 bg-purple-50'
                        : 'border-gray-200 hover:border-purple-300'
                    }`}
                    onClick={() => toggleServiceSelection(service.id)}
                  >
                    <div className="flex items-start gap-3">
                      <Checkbox 
                        checked={selectedServices[service.id] || false}
                        onCheckedChange={() => toggleServiceSelection(service.id)}
                        className="mt-1"
                      />
                      <div className="flex-1">
                        <div className="flex items-start justify-between">
                          <div>
                            <h4 className="font-semibold text-gray-900">
                              {service.sub_service_name}
                            </h4>
                            <p className="text-xs text-gray-500 mt-0.5">
                              {service.service_id?.replace(/-/g, ' ')}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-lg font-bold text-purple-600">
                              {CURRENCY}{(service.price || 0).toLocaleString()}
                            </p>
                            <p className="text-xs text-gray-500 flex items-center gap-1 justify-end">
                              <Clock className="h-3 w-3" />
                              {service.duration_minutes || 60} min
                            </p>
                          </div>
                        </div>
                        
                        {service.description && !service.description.startsWith('modes:') && (
                          <p className="text-sm text-gray-600 mt-2 bg-gray-50 p-2 rounded" data-testid={`service-description-${service.id}`}>
                            {service.description}
                          </p>
                        )}
                        
                        <div className="flex gap-2 mt-2">
                          {service.in_store && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 text-gray-600 rounded text-xs">
                              <Store className="h-3 w-3" />
                              In-Store
                            </span>
                          )}
                          {service.home_service && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-100 text-blue-600 rounded text-xs">
                              <Home className="h-3 w-3" />
                              Home Visit
                            </span>
                          )}
                          {service.travel_service && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-green-100 text-green-600 rounded text-xs">
                              <Car className="h-3 w-3" />
                              Travel
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-8 text-gray-500">
                  <p>This provider hasn&apos;t added any services yet.</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Why Book This Provider */}
          {provider.is_verified && (
            <Card className="bg-gradient-to-br from-green-50 to-emerald-50 border-green-200">
              <CardContent className="p-6">
                <h3 className="font-semibold text-lg mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                  Why Book This Provider?
                </h3>
                <ul className="space-y-2 text-sm text-gray-700">
                  <li className="flex items-start gap-2">
                    <span className="text-green-600 mt-1">✓</span>
                    <span>Verified identity and credentials</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-green-600 mt-1">✓</span>
                    <span>Professional service provider</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-green-600 mt-1">✓</span>
                    <span>Secure payment through wallet</span>
                  </li>
                  {provider.is_premium && (
                    <li className="flex items-start gap-2">
                      <span className="text-amber-600 mt-1">⭐</span>
                      <span>Premium member with priority support</span>
                    </li>
                  )}
                </ul>
              </CardContent>
            </Card>
          )}

          {/* Portfolio (work photos, not the feed), opening times and map */}
          <ProfileExtras providerAuthId={provider.auth_id} />

          {/* Reviews Section - Phase 3 */}
          <Card data-testid="reviews-section">
            <CardHeader>
              <CardTitle className="text-lg flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Star className="h-5 w-5 text-amber-500" />
                  Reviews
                </div>
                {reviewsStats.total_reviews > 0 && (
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1">
                      <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                      <span className="font-bold">{reviewsStats.avg_rating}</span>
                    </div>
                    <span className="text-sm text-gray-500">
                      ({reviewsStats.total_reviews} review{reviewsStats.total_reviews !== 1 ? 's' : ''})
                    </span>
                  </div>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loadingReviews ? (
                <div className="text-center py-4">
                  <Loader2 className="h-6 w-6 animate-spin mx-auto text-purple-600" />
                  <p className="text-sm text-gray-500 mt-2">Loading reviews...</p>
                </div>
              ) : reviews.length > 0 ? (
                <div className="space-y-4">
                  {reviews.map((review) => (
                    <div key={review.id} className="border-b last:border-b-0 pb-4 last:pb-0">
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <p className="font-medium text-gray-900">{review.reviewer_name || "Anonymous"}</p>
                          <div className="flex items-center gap-1 mt-1">
                            {[...Array(5)].map((_, i) => (
                              <Star
                                key={i}
                                className={`h-3 w-3 ${
                                  i < review.rating
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-gray-300"
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                        <span className="text-xs text-gray-500">
                          {new Date(review.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      
                      {review.comment && (
                        <p className="text-sm text-gray-700 mt-2">{review.comment}</p>
                      )}
                      
                      {review.provider_reply && (
                        <div className="mt-3 pl-4 border-l-2 border-purple-200 bg-purple-50 p-3 rounded-r">
                          <p className="text-xs font-medium text-purple-700 mb-1">Provider Response</p>
                          <p className="text-sm text-gray-700">{review.provider_reply}</p>
                        </div>
                      )}
                    </div>
                  ))}
                  
                  {reviewsStats.total_reviews > 5 && (
                    <div className="text-center pt-2">
                      <p className="text-sm text-gray-500">
                        Showing {reviews.length} of {reviewsStats.total_reviews} reviews
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-6 text-gray-500">
                  <MessageSquare className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">No reviews yet</p>
                  <p className="text-xs mt-1">Be the first to book and leave a review!</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Fixed Booking Bar */}
      {provider.services?.length > 0 && (
        <div className="fixed bottom-20 md:bottom-4 left-0 right-0 bg-white border-t shadow-lg p-4 z-40">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-4">
            <div>
              {selectedServicesList.length > 0 ? (
                <>
                  <p className="text-sm text-gray-600">
                    {selectedServicesList.length} service{selectedServicesList.length !== 1 ? 's' : ''} selected
                  </p>
                  <p className="text-xl font-bold text-purple-600">
                    {CURRENCY}{totalPrice.toLocaleString()}
                    <span className="text-sm font-normal text-gray-500 ml-2">
                      ({totalDuration} min)
                    </span>
                  </p>
                </>
              ) : (
                <p className="text-sm text-gray-500">Select services to book</p>
              )}
            </div>
            <Button
              size="lg"
              onClick={handleProceedToDateTime}
              disabled={selectedServicesList.length === 0}
              className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 disabled:opacity-50"
              data-testid="proceed-to-datetime-btn"
            >
              <Calendar className="mr-2 h-5 w-5" />
              Choose Date & Time
            </Button>
          </div>
        </div>
      )}

      <BottomNavSpacer />
      <BottomNavigation />
    </div>
  );
};

export default ProviderProfileScreen;
