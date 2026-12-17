import { PasswordInput } from "@/components/ui/password-input";
import BuiltBy from "@/components/BuiltBy";
import { useState, useEffect } from "react";
import LocationPicker from "@/components/LocationPicker";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import LearnCard from "@/components/LearnCard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import CountryPicker from "@/components/CountryPicker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { CustomRequestBanner } from "@/components/CustomRequestEntry";
import { ArrowLeft, User, Mail, Phone, Save, Loader2, LogOut, Shield, Star, MapPin, FileText, Building2, CalendarClock, CalendarDays, Ticket, PartyPopper, ShieldCheck, ShoppingBag, AlertTriangle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { usersAPI, stylistsAPI, kycAPI } from "@/services/api";
import PresenceToggle from "@/components/PresenceToggle";
import PublicProfileCard from "@/components/PublicProfileCard";
import { loginWithEmail } from "@/services/authService";
import { useAuth } from "@/contexts/AuthContext";
import { TOAST_MESSAGES, APP_NAME, CURRENCY } from "@/utils/constants";
import BottomNavigation from "@/components/BottomNavigation";
import KYCStatusBadge from "@/components/KYCStatusBadge";
import LoadingSpinner from "@/components/LoadingSpinner";
import EmptyState from "@/components/EmptyState";
import PersonAvatar, { PersonVerified } from "@/components/PersonAvatar";
import AvatarUploader from "@/components/AvatarUploader";
import CertifiedBadge, { useOwnCertified } from "@/components/CertifiedBadge";
import { avatarOf, isVerifiedProfile, providerKindLabel, verifiedKindLabel } from "@/utils/profile";
import NotificationBell from "@/components/NotificationBell";
import ThemePicker from "@/components/ThemePicker";
import { currencySymbol } from "@/utils/money";
import { joinedLabel } from "@/utils/serverTime";
import UsernameCard from "@/components/UsernameCard";

const DELETE_CONFIRMATION_PHRASE = "DELETE MY ACCOUNT";

const ProfileScreen = () => {
  const navigate = useNavigate();
  const { user, userData, providerData, displayName, role, isProvider, signOut, refreshUser } = useAuth();
  const [loading, setLoading] = useState(false);
  const [photo, setPhoto] = useState(null);
  const certified = useOwnCertified(userData?.auth_id, isProvider);
  const [editing, setEditing] = useState(false);
  const [editingProvider, setEditingProvider] = useState(false);

  // Phase 5 - KYC status
  const [kycStatus, setKycStatus] = useState("not_submitted");

  // Phase 6 - Delete Account modal state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBlockers, setDeleteBlockers] = useState(null); // null = checking, [] = free to delete
  const [deletePhrase, setDeletePhrase] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);

  // User form data
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    // Phase 1.9 - Privacy & Identity fields
    country: "",
    city: "",
    gender: "",
    country_code: "NG",
    region: "",
    area_id: null,
    latitude: null,
    longitude: null,
    location_address: "",
  });
  
  // Provider form data
  const [providerFormData, setProviderFormData] = useState({
    hourly_rate: 0,
    bio: "",
    location: "",
    // Phase 1.9 - Provider Type
    provider_type: "individual",
    business_name: "",
    area_id: null,
    latitude: null,
    longitude: null,
    location_address: "",
    travel_radius_km: "",
    travel_fee_per_km: "",
  });

  // Initialize form data from userData or user metadata
  useEffect(() => {
    if (userData) {
      setFormData({
        name: userData.name || "",
        phone: userData.phone || "",
        // Phase 1.9 fields
        country: userData.country || "",
        city: userData.city || "",
        gender: userData.gender || "",
        country_code: userData.country_code || "NG",
        region: userData.region || "",
        area_id: userData.area_id || null,
        latitude: userData.latitude ?? null,
        longitude: userData.longitude ?? null,
        location_address: userData.location_address || "",
      });
    } else if (user) {
      setFormData({
        name: user.user_metadata?.full_name || "",
        phone: user.user_metadata?.phone || "",
        country: "",
        city: "",
        gender: "",
      });
    }
  }, [userData, user]);

  // Initialize provider form data
  useEffect(() => {
    if (providerData) {
      setProviderFormData({
        hourly_rate: providerData.hourly_rate || 0,
        bio: providerData.bio || "",
        location: providerData.location || "",
        // Phase 1.9 - Provider Type
        provider_type: providerData.provider_type || "individual",
        business_name: providerData.business_name || "",
        area_id: userData?.area_id || null,
        latitude: userData?.latitude ?? null,
        longitude: userData?.longitude ?? null,
        location_address: userData?.location_address || "",
        travel_radius_km: providerData.travel_radius_km ?? "",
        travel_fee_per_km: providerData.travel_fee_per_km ?? "",
      });
    }
  }, [providerData, userData]);

  // Phase 5 - load KYC status
  useEffect(() => {
    const authId = userData?.auth_id;
    if (!authId) return;
    let cancelled = false;
    kycAPI.getMe(authId)
      .then((res) => {
        if (!cancelled) setKycStatus(res.data?.status || "not_submitted");
      })
      .catch(() => {
        if (!cancelled) setKycStatus("not_submitted");
      });
    return () => { cancelled = true; };
  }, [userData?.auth_id]);

  const handleUpdate = async (e) => {
    e.preventDefault();
    
    if (!userData?.id) {
      toast.error("Unable to update profile. Please try again later.");
      return;
    }

    setLoading(true);
    try {
      await usersAPI.update(userData.id, formData);
      toast.success("Profile updated successfully!", {
        description: "Your changes have been saved."
      });
      setEditing(false);
      await refreshUser();
    } catch (error) {
      console.error("Failed to update profile:", error);
      toast.error("Failed to update profile", {
        description: error.response?.data?.detail || error.message
      });
    } finally {
      setLoading(false);
    }
  };

  const handleProviderUpdate = async (e) => {
    e.preventDefault();
    
    if (!userData?.id) {
      toast.error("Unable to update provider info. Please try again later.");
      return;
    }

    setLoading(true);
    try {
      const { area_id, latitude, longitude, location_address, travel_radius_km, travel_fee_per_km, area_name, region, city, country_code, ...stylistFields } = providerFormData;
      const readable = [location_address, area_name, city].filter(Boolean).join(", ");
      await stylistsAPI.update(userData.id, {
        ...stylistFields,
        ...(readable ? { location: readable } : {}),
        travel_radius_km: travel_radius_km === "" ? null : Number(travel_radius_km),
        travel_fee_per_km: travel_fee_per_km === "" ? null : Number(travel_fee_per_km),
      });
      // Coordinates and area live on the user record (one place for everyone)
      if (area_id) {
        await usersAPI.update(userData.id, { area_id, latitude, longitude, location_address, country_code: country_code || "NG", region: region || "Lagos", city: city || "Lagos", country: "Nigeria" });
      }
      toast.success("Provider info updated successfully!", {
        description: "Your business profile has been updated."
      });
      setEditingProvider(false);
      await refreshUser();
    } catch (error) {
      console.error("Failed to update provider info:", error);
      toast.error("Failed to update provider info", {
        description: error.response?.data?.detail || error.message
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setFormData({
      name: userData?.name || user?.user_metadata?.full_name || "",
      phone: userData?.phone || user?.user_metadata?.phone || "",
      country: userData?.country || "",
      city: userData?.city || "",
      gender: userData?.gender || "",
      country_code: userData?.country_code || "NG",
      region: userData?.region || "",
      area_id: userData?.area_id || null,
      latitude: userData?.latitude ?? null,
      longitude: userData?.longitude ?? null,
      location_address: userData?.location_address || "",
    });
    setEditing(false);
  };

  const handleProviderCancel = () => {
    setProviderFormData({
      hourly_rate: providerData?.hourly_rate || 0,
      bio: providerData?.bio || "",
      location: providerData?.location || "",
      provider_type: providerData?.provider_type || "individual",
      business_name: providerData?.business_name || "",
      area_id: userData?.area_id || null,
      latitude: userData?.latitude ?? null,
      longitude: userData?.longitude ?? null,
      location_address: userData?.location_address || "",
      travel_radius_km: providerData?.travel_radius_km ?? "",
      travel_fee_per_km: providerData?.travel_fee_per_km ?? "",
    });
    setEditingProvider(false);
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

  // Phase 6 - Delete Account flow.
  // Requires: typed phrase "DELETE MY ACCOUNT" + correct password.
  // Step 1: re-authenticate via Supabase signInWithPassword (loginWithEmail)
  // Step 2: call backend soft-delete endpoint
  // Step 3: sign out + redirect to /login
  const handleDeleteAccount = async () => {
    const email = userData?.email || user?.email;
    if (!email) {
      toast.error("No email on file. Cannot proceed.");
      return;
    }
    if (deletePhrase.trim() !== DELETE_CONFIRMATION_PHRASE) {
      toast.error(`You must type exactly: ${DELETE_CONFIRMATION_PHRASE}`);
      return;
    }
    if (!deletePassword) {
      toast.error("Password is required");
      return;
    }
    setDeleteLoading(true);
    try {
      // Step 1 - re-auth to verify password
      try {
        await loginWithEmail(email, deletePassword);
      } catch (authErr) {
        toast.error("Incorrect password. Account NOT deleted.");
        setDeleteLoading(false);
        return;
      }
      // Step 2 - backend soft delete
      const authId = userData?.auth_id || user?.id;
      await usersAPI.deleteAccount(authId, deletePhrase.trim());
      toast.success("Your account has been deleted.");
      setDeleteOpen(false);
      // Step 3 - sign out + hard-redirect to /login
      try { await signOut(); } catch (_) { /* ignore */ }
      window.location.replace("/login?reason=account_deleted");
    } catch (err) {
      console.error("[delete-account] failed:", err);
      const detail = err?.response?.data?.detail;
      if (detail?.blockers) setDeleteBlockers(detail.blockers);
      const msg = typeof detail === "string" ? detail : (detail?.message || err?.message || "Failed to delete account");
      toast.error(msg);
      setDeleteLoading(false);
    }
  };

  // Show empty state if no user at all
  if (!user) {
    return (
      <div className="min-h-screen bg-gray-50">
        <header className="bg-white shadow-sm border-b">
          <div className="container mx-auto px-4 py-4 flex items-center gap-4">
            <Button variant="ghost" size="sm" onClick={() => navigate("/")}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <h1 className="text-xl font-bold">My Profile</h1>
          </div>
        </header>
        <div className="container mx-auto px-4 py-8">
          <EmptyState
            title="Not logged in"
            description="Please log in to view your profile"
            actionLabel="Go to Login"
            onAction={() => navigate("/login")}
          />
        </div>
        <BottomNavigation />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white shadow-sm border-b">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="sm" onClick={() => navigate(isProvider ? "/dashboard" : "/")}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <h1 className="text-xl font-bold">My Profile</h1>
          </div>
          <div className="flex items-center gap-2">
            <NotificationBell />
            {/* Logout Button in Header */}
            <Button
              onClick={handleSignOut}
              variant="outline"
              size="sm"
              className="text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200"
            >
              <LogOut className="h-4 w-4 mr-2" />
              Logout
            </Button>
          </div>
        </div>
      </header>

      {/* Content */}
      <div className="container mx-auto px-4 py-8 pb-24 sm:pb-8">
        <div className="max-w-2xl mx-auto space-y-6">
          <LearnCard isProvider={isProvider} />
          {/* Profile Card */}
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 min-w-0 text-center sm:text-left">
                  <div className="flex flex-col items-center gap-2 shrink-0">
                    <PersonAvatar
                      authId={userData?.auth_id}
                      src={photo || avatarOf(providerData) || avatarOf(userData)}
                      name={displayName}
                      size={80}
                      self
                    />
                    <AvatarUploader userData={userData} isProvider={isProvider} onDone={async (url) => { setPhoto(url); await refreshUser(); }} />
                  </div>
                  <div className="min-w-0 w-full sm:w-auto">
                    <CardTitle className="text-xl sm:text-2xl flex items-center justify-center sm:justify-start gap-2 flex-wrap break-words">
                      {displayName}
                      <PersonVerified authId={userData?.auth_id} verified={isVerifiedProfile(providerData) || isVerifiedProfile(userData) || kycStatus === "verified"} size={22} />
                    </CardTitle>
                    <div className="flex items-center justify-center sm:justify-start gap-2 mt-2 flex-wrap">
                      <Badge variant="outline" className="capitalize">
                        {role === "stylist" || role === "provider" ? "Provider" : "Customer"}
                      </Badge>
                      {isProvider && providerData?.is_verified && kycStatus !== "verified" && (
                        <Badge className="bg-green-50 text-green-700 border-green-200">
                          <Shield className="h-3 w-3 mr-1" />
                          Verified
                        </Badge>
                      )}
                      <CertifiedBadge certified={certified} size="md" />
                      {isProvider && providerData?.is_premium && (
                        <Badge className="bg-amber-50 text-amber-700 border-amber-200">
                          <Star className="h-3 w-3 mr-1" />
                          Premium
                        </Badge>
                      )}
                      {/* Phase 5/6 - Verified badge w/ account type */}
                      {/* Providers get their kind (Business, Creator, Event Planner, Independent Professional).
                          Customers get nothing extra: the KYC "Verified" badge below already says it. */}
                      {isProvider && (kycStatus === "verified" ? (
                        <Badge
                          className="bg-emerald-50 text-emerald-700 border-emerald-200"
                          data-testid="verified-account-badge"
                        >
                          <Shield className="h-3 w-3 mr-1" />
                          {verifiedKindLabel({ isProvider, providerType: providerData?.provider_type, accountType: userData?.account_type })}
                        </Badge>
                      ) : (
                        <Badge variant="outline" data-testid="account-type-badge">
                          {providerKindLabel({ isProvider, providerType: providerData?.provider_type, accountType: userData?.account_type })}
                        </Badge>
                      ))}
                      <button onClick={() => navigate("/profile/kyc")} data-testid="kyc-link-from-profile">
                        <KYCStatusBadge status={kycStatus} />
                      </button>
                    </div>
                  </div>
                </div>
                {!editing && (
                  <Button onClick={() => setEditing(true)} size="sm" className="w-full sm:w-auto">
                    Edit Profile
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {editing ? (
                <form onSubmit={handleUpdate} className="space-y-6">
                  <div>
                    <Label htmlFor="name">Full Name *</Label>
                    <div className="relative mt-2">
                      <User className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                      <Input
                        id="name"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="pl-10"
                        placeholder="Enter your full name"
                        required
                      />
                    </div>
                  </div>

                  {/* Email - Read Only (Phase 1.9) */}
                  <div>
                    <Label htmlFor="email">Email Address (from account)</Label>
                    <div className="relative mt-2">
                      <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                      <Input
                        id="email"
                        type="email"
                        value={userData?.email || user?.email || ""}
                        className="pl-10 bg-gray-50 cursor-not-allowed"
                        disabled
                        readOnly
                      />
                    </div>
                    <p className="text-xs text-gray-500 mt-1">Email cannot be changed here</p>
                  </div>

                  <div>
                    <Label htmlFor="phone">Phone Number</Label>
                    <div className="relative mt-2">
                      <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                      <Input
                        id="phone"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        className="pl-10"
                        placeholder="+234..."
                      />
                    </div>
                  </div>

                  {/* Location: area list + GPS, no typing needed */}
                  <LocationPicker
                    value={formData}
                    onChange={(v) => setFormData({ ...formData, ...v, country: v.country_code === "NG" ? "Nigeria" : formData.country })}
                  />

                  {/* Phase 1.9 - Gender (Optional) */}
                  <div>
                    <Label htmlFor="gender">Gender (optional)</Label>
                    <Select
                      value={formData.gender}
                      onValueChange={(value) => setFormData({ ...formData, gender: value })}
                    >
                      <SelectTrigger className="mt-2">
                        <SelectValue placeholder="Select gender (optional)" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="male">Male</SelectItem>
                        <SelectItem value="female">Female</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                        <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex gap-3">
                    <Button type="submit" disabled={loading} className="flex-1">
                      {loading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Save className="mr-2 h-4 w-4" />
                          Save Changes
                        </>
                      )}
                    </Button>
                    <Button type="button" variant="outline" onClick={handleCancel} disabled={loading}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start gap-3 p-4 bg-gray-50 rounded-lg">
                    <Mail className="h-5 w-5 text-gray-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600">Email (private)</p>
                      <p className="font-medium">{userData?.email || user?.email || "Not set"}</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-4 bg-gray-50 rounded-lg">
                    <Phone className="h-5 w-5 text-gray-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600">Phone</p>
                      <p className="font-medium">{userData?.phone || user?.user_metadata?.phone || "Not provided"}</p>
                    </div>
                  </div>

                  {/* Phase 1.9 - Location Display */}
                  {(userData?.city || userData?.country) && (
                    <div className="flex items-start gap-3 p-4 bg-gray-50 rounded-lg">
                      <MapPin className="h-5 w-5 text-gray-600 mt-0.5" />
                      <div>
                        <p className="text-sm text-gray-600">Location</p>
                        <p className="font-medium">
                          {[userData?.city, userData?.country].filter(Boolean).join(", ") || "Not set"}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-start gap-3 p-4 bg-gray-50 rounded-lg">
                    <User className="h-5 w-5 text-gray-600 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600">Account Type</p>
                      <p className="font-medium capitalize">
                        {role === "stylist" || role === "provider" ? "Service Provider" : "Customer"}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Appearance */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Appearance</CardTitle>
            </CardHeader>
            <CardContent>
              <ThemePicker />
            </CardContent>
          </Card>

          {isProvider && <PublicProfileCard />}

          <PresenceToggle />

          <CountryPicker value={userData?.country_code} />

          <CustomRequestBanner />

          <Card>
            <CardHeader><CardTitle className="text-lg">Events &amp; Tickets</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Button className="w-full justify-start h-12" onClick={() => navigate("/providers?type=event_planner")} data-testid="profile-request-event-quote"><PartyPopper className="h-4 w-4 mr-2" /> Request an event quote</Button>
                <p className="mt-2 text-xs text-gray-500">Pick an event planner and send your details. When they reply, view your quote in My Event Requests.</p>
              </div>
              <Button variant="outline" className="justify-start h-12" onClick={() => navigate("/event-requests")} data-testid="profile-event-requests"><CalendarDays className="h-4 w-4 mr-2" /> My Event Requests</Button>
              <Button variant="outline" className="justify-start h-12" onClick={() => navigate("/tickets")} data-testid="profile-my-tickets"><Ticket className="h-4 w-4 mr-2" /> My Tickets</Button>
              <Button variant="outline" className="justify-start h-12" onClick={() => navigate("/safety/contact")} data-testid="profile-safety"><ShieldCheck className="h-4 w-4 mr-2" /> Safety &amp; emergency contact</Button>
              <Button variant="outline" className="justify-start h-12" onClick={() => navigate("/shop/orders")} data-testid="profile-my-orders"><ShoppingBag className="h-4 w-4 mr-2" /> My Orders</Button>
              <Button variant="outline" className="justify-start h-12" onClick={() => navigate("/events")} data-testid="profile-events"><CalendarDays className="h-4 w-4 mr-2" /> Browse Events</Button>
            </CardContent>
          </Card>

          {/* Provider-specific info */}
          {isProvider && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg">Provider Information</CardTitle>
                  {!editingProvider && (
                    <Button onClick={() => setEditingProvider(true)} size="sm" variant="outline">
                      Edit Info
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {editingProvider ? (
                  <form onSubmit={handleProviderUpdate} className="space-y-6">
                    {/* Provider type is fixed at sign up and cannot be switched */}
                    <div>
                      <Label>Provider Type</Label>
                      <p className="mt-2 text-sm font-medium" data-testid="provider-type-fixed">
                        {providerFormData.provider_type === "business" ? "Business" : providerFormData.provider_type === "creator" ? "Content Creator" : "Independent Professional"}
                      </p>
                      <p className="text-xs text-gray-500">Your provider type was chosen when you signed up and cannot be changed.</p>
                    </div>

                    {/* Phase 1.9 - Business Name (only shown if provider_type is business) */}
                    {providerFormData.provider_type === "business" && (
                      <div>
                        <Label htmlFor="business_name">Business Name *</Label>
                        <div className="relative mt-2">
                          <Building2 className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                          <Input
                            id="business_name"
                            value={providerFormData.business_name}
                            onChange={(e) => setProviderFormData({ ...providerFormData, business_name: e.target.value })}
                            className="pl-10"
                            placeholder="Your business name"
                            required={providerFormData.provider_type === "business"}
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <Label>Where clients find you</Label>
                      <div className="mt-2">
                        <LocationPicker
                          value={providerFormData}
                          addressLabel="Your studio or shop address (shown only after a booking is confirmed)"
                          onChange={(v) => setProviderFormData({ ...providerFormData, ...v })}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="travel-radius">Home service range (km)</Label>
                        <Input id="travel-radius" inputMode="decimal" className="mt-2" value={providerFormData.travel_radius_km} onChange={(e) => setProviderFormData({ ...providerFormData, travel_radius_km: e.target.value })} placeholder="e.g. 15 (blank = no home visits)" />
                      </div>
                      <div>
                        <Label htmlFor="travel-fee">Travel fee per km ({currencySymbol()})</Label>
                        <Input id="travel-fee" inputMode="decimal" className="mt-2" value={providerFormData.travel_fee_per_km} onChange={(e) => setProviderFormData({ ...providerFormData, travel_fee_per_km: e.target.value })} placeholder="optional" />
                      </div>
                    </div>

                    <div>
                      <Label htmlFor="bio">Bio</Label>
                      <Textarea
                        id="bio"
                        value={providerFormData.bio}
                        onChange={(e) => setProviderFormData({ ...providerFormData, bio: e.target.value })}
                        className="mt-2"
                        placeholder="Tell clients about yourself and your services..."
                        rows={4}
                      />
                    </div>

                    <div className="flex gap-3">
                      <Button type="submit" disabled={loading} className="flex-1">
                        {loading ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Saving...
                          </>
                        ) : (
                          <>
                            <Save className="mr-2 h-4 w-4" />
                            Save Provider Info
                          </>
                        )}
                      </Button>
                      <Button type="button" variant="outline" onClick={handleProviderCancel} disabled={loading}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 bg-purple-50 rounded-lg">
                      <div>
                        <p className="text-sm text-gray-600">Manage Your Services</p>
                        <p className="text-sm text-gray-500">Set pricing, duration & availability</p>
                      </div>
                      <Button 
                        variant="default" 
                        onClick={() => navigate("/provider/services")}
                        className="bg-purple-600 hover:bg-purple-700"
                      >
                        My Services
                      </Button>
                    </div>

                    {/* Phase 1.9 - Provider Type Display */}
                    <div className="flex items-start gap-3 p-4 bg-gray-50 rounded-lg">
                      <Building2 className="h-5 w-5 text-gray-600 mt-0.5" />
                      <div>
                        <p className="text-sm text-gray-600">Provider Type</p>
                        <p className="font-medium capitalize">
                          {providerData?.provider_type === "business" 
                            ? `Business${providerData?.business_name ? ` - ${providerData.business_name}` : ''}` 
                            : providerData?.provider_type === "creator" ? "Content Creator" : providerData?.provider_type === "event_planner" ? "Event Planner" : "Independent Professional"}
                        </p>
                      </div>
                    </div>

                    {providerData?.location && (
                      <div className="flex items-start gap-3 p-4 bg-gray-50 rounded-lg">
                        <MapPin className="h-5 w-5 text-gray-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-600">Service Location</p>
                          <p className="font-medium">{providerData.location}</p>
                        </div>
                      </div>
                    )}

                    {providerData?.bio && (
                      <div className="flex items-start gap-3 p-4 bg-gray-50 rounded-lg">
                        <FileText className="h-5 w-5 text-gray-600 mt-0.5" />
                        <div>
                          <p className="text-sm text-gray-600">Bio</p>
                          <p className="font-medium">{providerData.bio}</p>
                        </div>
                      </div>
                    )}

                    {!providerData?.location && !providerData?.bio && (
                      <p className="text-sm text-gray-500 text-center py-4">
                        Add a location and bio to help clients find you!
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <UsernameCard />

          {joinedLabel(userData?.created_at || user?.created_at) && (
            <p className="text-center text-sm text-gray-500 mb-3" data-testid="joined-date">{joinedLabel(userData?.created_at || user?.created_at)}</p>
          )}

          {/* Logout Button at Bottom */}
          <Card className="bg-red-50 border-red-200">
            <CardContent className="p-4 space-y-3">
              {/* My Bookings - Desktop only for customers (BottomNav hidden on desktop) */}
              {!isProvider && (
                <Button
                  onClick={() => navigate("/bookings")}
                  variant="outline"
                  className="w-full hidden md:flex items-center justify-center"
                  data-testid="my-bookings-btn"
                >
                  <CalendarClock className="h-4 w-4 mr-2" />
                  My Bookings
                </Button>
              )}
              <Button
                onClick={handleSignOut}
                variant="outline"
                className="w-full text-red-600 hover:text-red-700 hover:bg-red-100 border-red-300"
              >
                <LogOut className="h-4 w-4 mr-2" />
                Sign Out of {APP_NAME}
              </Button>
            </CardContent>
          </Card>

          {/* Phase 6 - Danger Zone: permanent account deletion */}
          <Card className="border-red-300 bg-red-50/60" data-testid="danger-zone-card">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2 text-red-700">
                <AlertTriangle className="h-4 w-4" />
                Danger Zone
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-red-700/90">
                Deleting your account is permanent. Your profile will be hidden from
                the marketplace and you will no longer be able to sign in. Your
                bookings, wallet history and payouts are preserved for compliance.
              </p>
              <Button
                onClick={() => {
                  setDeletePhrase("");
                  setDeletePassword("");
                  setDeleteBlockers(null);
                  setDeleteOpen(true);
                  usersAPI.deleteCheck().then((r) => setDeleteBlockers(r.data?.blockers || [])).catch(() => setDeleteBlockers([]));
                }}
                variant="outline"
                className="w-full text-red-700 border-red-400 hover:bg-red-100"
                data-testid="open-delete-account-btn"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Delete My Account
              </Button>
            </CardContent>
          </Card>

          <Dialog open={deleteOpen} onOpenChange={(o) => !deleteLoading && setDeleteOpen(o)}>
            <DialogContent data-testid="delete-account-dialog">
              <DialogHeader>
                <DialogTitle className="text-red-700 flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5" />
                  Delete Account
                </DialogTitle>
                <DialogDescription>
                  This action cannot be undone. To confirm, type
                  <span className="font-mono font-semibold mx-1">DELETE MY ACCOUNT</span>
                  and re-enter your password.
                </DialogDescription>
              </DialogHeader>
              {deleteBlockers && deleteBlockers.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" data-testid="delete-blockers">
                  <p className="font-semibold text-amber-900 mb-1">Please finish these first:</p>
                  <ul className="space-y-1">
                    {deleteBlockers.map((b) => (
                      <li key={b.key} className="text-amber-900">
                        <span className="font-medium">{b.label}{b.count > 1 ? ` (${b.count})` : ""}</span>
                        <span className="block text-xs text-amber-800">{b.hint}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-amber-800 mt-2">When you delete, your services, shop items, events and posts are removed from iStylist.</p>
                </div>
              )}
              <div className="space-y-4 py-2">
                <div>
                  <Label htmlFor="delete-phrase">
                    Type <span className="font-mono">DELETE MY ACCOUNT</span> to confirm
                  </Label>
                  <Input
                    id="delete-phrase"
                    value={deletePhrase}
                    onChange={(e) => setDeletePhrase(e.target.value)}
                    placeholder="DELETE MY ACCOUNT"
                    autoComplete="off"
                    className="mt-2 font-mono"
                    data-testid="delete-phrase-input"
                  />
                </div>
                <div>
                  <Label htmlFor="delete-password">Re-enter your password</Label>
                  <PasswordInput
                    id="delete-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    className="mt-2"
                    data-testid="delete-password-input"
                  />
                </div>
              </div>
              <DialogFooter className="gap-2 sm:gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDeleteOpen(false)}
                  disabled={deleteLoading}
                  data-testid="delete-cancel-btn"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleDeleteAccount}
                  disabled={
                    deleteLoading ||
                    (deleteBlockers || []).length > 0 ||
                    deletePhrase.trim() !== DELETE_CONFIRMATION_PHRASE ||
                    !deletePassword
                  }
                  className="bg-red-600 hover:bg-red-700 text-white"
                  data-testid="delete-confirm-btn"
                >
                  {deleteLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Deleting...
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4 mr-2" />
                      Delete My Account
                    </>
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <BuiltBy className="py-4 mb-20" />
      <BottomNavigation />
    </div>
  );
};

export default ProfileScreen;
