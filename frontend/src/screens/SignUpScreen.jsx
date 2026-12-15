import { PasswordInput } from "@/components/ui/password-input";
import BuiltBy from "@/components/BuiltBy";
import AuthBackdrop from "@/components/AuthBackdrop";
import React, { useEffect, useState } from "react";
import { API_BASE } from "@/utils/constants";
import { signUpWithEmail } from "@/services/authService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { APP_NAME, APP_TAGLINE } from "@/utils/constants";
import { Loader2, User, Scissors, Briefcase, Camera, PartyPopper } from "lucide-react";

export default function SignUpScreen() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState("");
  const [uStatus, setUStatus] = useState(null);
  const [role, setRole] = useState("user");
  // Phase 5 - account type (individual / business)
  const [accountType, setAccountType] = useState("individual");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const n = username.trim().replace(/^@/, "").toLowerCase();
    if (!n) { setUStatus(null); return undefined; }
    const t = setTimeout(() => {
      fetch(`${API_BASE}/username/available?name=${encodeURIComponent(n)}`).then((r) => r.json()).then(setUStatus).catch(() => setUStatus(null));
    }, 400);
    return () => clearTimeout(t);
  }, [username]);

  const handleSignUp = async (e) => {
    e?.preventDefault();
    
    if (!fullName || !email || !password) {
      toast.error("Please fill in all required fields");
      return;
    }

    if (password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }

    if (username.trim() && uStatus && !uStatus.available) {
      toast.error(uStatus.reason || "Please choose another username");
      return;
    }

    try {
      setLoading(true);
      await signUpWithEmail({ username, email, password, phone, fullName, role, accountType: role === "provider" ? accountType : "individual" });
      toast.success("Account created! Enter the code we emailed you.");
      navigate(`/verify-email?email=${encodeURIComponent(email.trim())}`);
    } catch (error) {
      console.error("SignUp error:", error);
      toast.error(error.message || "Failed to sign up. Try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-pink-50 via-purple-50 to-indigo-50 py-8 px-4">
      <AuthBackdrop placement="signup" />
      <div className="w-full max-w-md p-8 bg-white/95 backdrop-blur rounded-2xl shadow-xl relative z-10">
        
        {/* Logo & Branding */}
        <div className="flex flex-col items-center mb-6">
          <div className="w-20 h-20 bg-gradient-to-br from-pink-500 via-purple-500 to-indigo-500 rounded-2xl flex items-center justify-center text-white text-2xl font-bold shadow-lg mb-4">
            <span className="text-3xl">i</span>
          </div>
          <h1 className="text-2xl font-bold bg-gradient-to-r from-pink-600 via-purple-600 to-indigo-600 bg-clip-text text-transparent">
            {APP_NAME}
          </h1>
          <p className="text-sm text-gray-500 mt-1">{APP_TAGLINE}</p>
        </div>

        {/* Header */}
        <h2 className="text-xl font-semibold text-center text-gray-800 mb-6">
          Create Your Account
        </h2>

        {/* Signup Form */}
        <form onSubmit={handleSignUp} className="space-y-4">
          <Input
            type="text"
            placeholder="Full Name *"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="h-12 text-base"
            required
          />
          
          <div>
            <Input
              type="text"
              placeholder="@username (optional)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="h-12 text-base"
              autoCapitalize="none"
              maxLength={21}
            />
            {uStatus && <p className={`text-xs mt-1 ${uStatus.available ? "text-green-600" : "text-red-600"}`}>{uStatus.available ? "Available" : uStatus.reason}</p>}
          </div>

          <Input
            type="email"
            placeholder="Email Address *"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-12 text-base"
            autoComplete="email"
            required
          />
          
          <PasswordInput
            placeholder="Password (min 6 characters) *"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-12 text-base"
            autoComplete="new-password"
            required
          />
          
          <Input
            type="tel"
            placeholder="Phone Number (optional)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="h-12 text-base"
          />

          {/* Role Selection */}
          <div className="pt-2">
            <p className="text-sm text-gray-600 mb-3">I want to:</p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setRole("user")}
                className={`flex flex-col items-center p-4 rounded-xl border-2 transition-all ${
                  role === "user"
                    ? "border-purple-500 bg-purple-50 text-purple-700"
                    : "border-gray-200 hover:border-gray-300 text-gray-600"
                }`}
              >
                <User className={`h-6 w-6 mb-2 ${role === "user" ? "text-purple-500" : "text-gray-400"}`} />
                <span className="font-medium">Book Services</span>
                <span className="text-xs mt-1 opacity-70">As a Customer</span>
              </button>
              
              <button
                type="button"
                onClick={() => setRole("provider")}
                className={`flex flex-col items-center p-4 rounded-xl border-2 transition-all ${
                  role === "provider"
                    ? "border-purple-500 bg-purple-50 text-purple-700"
                    : "border-gray-200 hover:border-gray-300 text-gray-600"
                }`}
              >
                <Scissors className={`h-6 w-6 mb-2 ${role === "provider" ? "text-purple-500" : "text-gray-400"}`} />
                <span className="font-medium">Offer Services</span>
                <span className="text-xs mt-1 opacity-70">As a Provider</span>
              </button>
            </div>
          </div>

          {/* Phase 5 - Account Type Selection */}
          {role === "provider" && (
          <div className="pt-2">
            <p className="text-sm font-medium text-gray-800">What best describes the services you offer?</p>
            <p className="text-xs text-gray-500 mb-3">Choose the account type that best matches how you provide services on iStylist.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setAccountType("individual")}
                data-testid="account-type-individual"
                className={`flex flex-col items-start text-left p-4 rounded-xl border-2 transition-all ${
                  accountType === "individual"
                    ? "border-purple-500 bg-purple-50"
                    : "border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <User className={`h-5 w-5 ${accountType === "individual" ? "text-purple-500" : "text-gray-400"}`} />
                  <span className={`font-medium ${accountType === "individual" ? "text-purple-700" : "text-gray-700"}`}>
                    Independent Professional
                  </span>
                </div>
                <span className="text-xs text-gray-500 leading-snug">
                  For independent professionals, freelancers and self-employed service providers offering services under their own name.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAccountType("business")}
                data-testid="account-type-business"
                className={`flex flex-col items-start text-left p-4 rounded-xl border-2 transition-all ${
                  accountType === "business"
                    ? "border-purple-500 bg-purple-50"
                    : "border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <Briefcase className={`h-5 w-5 ${accountType === "business" ? "text-purple-500" : "text-gray-400"}`} />
                  <span className={`font-medium ${accountType === "business" ? "text-purple-700" : "text-gray-700"}`}>
                    Business
                  </span>
                </div>
                <span className="text-xs text-gray-500 leading-snug">
                  For salons, spas, beauty studios, fashion brands, boutiques, agencies and other businesses offering services through a business or team.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAccountType("creator")}
                data-testid="account-type-creator"
                className={`flex flex-col items-start text-left p-4 rounded-xl border-2 transition-all ${
                  accountType === "creator"
                    ? "border-purple-500 bg-purple-50"
                    : "border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <Camera className={`h-5 w-5 ${accountType === "creator" ? "text-purple-500" : "text-gray-400"}`} />
                  <span className={`font-medium ${accountType === "creator" ? "text-purple-700" : "text-gray-700"}`}>
                    Content Creator
                  </span>
                </div>
                <span className="text-xs text-gray-500 leading-snug">
                  For photographers, videographers, editors, influencers and digital creators who showcase their work and accept bookings.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAccountType("event_planner")}
                data-testid="account-type-event-planner"
                className={`flex flex-col items-start text-left p-4 rounded-xl border-2 transition-all ${
                  accountType === "event_planner"
                    ? "border-purple-500 bg-purple-50"
                    : "border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <PartyPopper className={`h-5 w-5 ${accountType === "event_planner" ? "text-purple-500" : "text-gray-400"}`} />
                  <span className={`font-medium ${accountType === "event_planner" ? "text-purple-700" : "text-gray-700"}`}>
                    Event Planner
                  </span>
                </div>
                <span className="text-xs text-gray-500 leading-snug">
                  For independent event planners and event management companies that plan and coordinate weddings, parties and corporate events, with customised event quotes.
                </span>
              </button>
            </div>
          </div>
          )}

          <Button 
            type="submit"
            className="w-full h-12 text-base bg-gradient-to-r from-pink-500 via-purple-500 to-indigo-500 hover:from-pink-600 hover:via-purple-600 hover:to-indigo-600 transition-all mt-4"
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Creating Account...
              </>
            ) : (
              "Create Account"
            )}
          </Button>
        </form>

        {/* Login Link */}
        <p className="text-center mt-6 text-gray-600">
          Already have an account?{" "}
          <span
            className="text-purple-600 font-medium cursor-pointer hover:underline"
            onClick={() => navigate("/login")}
          >
            Sign In
          </span>
        </p>

        {/* Phase 8 - compliance links */}
        <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-gray-500" data-testid="signup-legal-links">
          <a href="/privacy" className="hover:text-purple-600">Privacy</a>
          <a href="/terms" className="hover:text-purple-600">Terms</a>
          <a href="/community-guidelines" className="hover:text-purple-600">Community Guidelines</a>
          <a href="/refund-policy" className="hover:text-purple-600">Refunds</a>
          <a href="/safety" className="hover:text-purple-600">Safety</a>
          <a href="/support" className="hover:text-purple-600">Support</a>
        </div>
        <BuiltBy className="mt-4" />
      </div>
    </div>
  );
}
