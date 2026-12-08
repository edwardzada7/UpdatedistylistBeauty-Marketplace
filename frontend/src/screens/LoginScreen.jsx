import { PasswordInput } from "@/components/ui/password-input";
import BuiltBy from "@/components/BuiltBy";
import AuthBackdrop from "@/components/AuthBackdrop";
import React, { useState, useEffect } from "react";
import { rememberGuestChoice } from "@/utils/guestShop";
import { loginWithEmail } from "@/services/authService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { APP_NAME, APP_TAGLINE } from "@/utils/constants";
import { Loader2 } from "lucide-react";

export default function LoginScreen() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  // Phase 6 - surface a clear message when a deleted account was just signed out
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("reason") === "account_deleted") {
      toast.error("This account has been deleted and can no longer sign in.", {
        duration: 6000,
      });
    }
  }, []);

  const handleEmailLogin = async (e) => {
    e?.preventDefault();
    
    if (!email || !password) {
      toast.error("Please enter your email or @username and password");
      return;
    }
    
    try {
      setLoading(true);
      await loginWithEmail(email, password);
      toast.success("Logged in successfully!");
      let next = "/home";
      try {
        const saved = sessionStorage.getItem("POST_LOGIN_REDIRECT");
        if (saved && saved.startsWith("/")) next = saved;
        sessionStorage.removeItem("POST_LOGIN_REDIRECT");
      } catch (_) { /* storage unavailable */ }
      navigate(next, { replace: true });
    } catch (error) {
      console.error("[LoginScreen] Login error:", error);
      // Safely extract error message to avoid any body stream issues
      let errorMessage = "Failed to login. Check credentials.";
      try {
        if (error instanceof Error && error.message) {
          errorMessage = error.message;
        } else if (typeof error === 'string') {
          errorMessage = error;
        }
      } catch (e) {
        // Use default message
      }
      if (/not confirmed|not verified/i.test(errorMessage)) {
        toast.error("Please confirm your email first. Enter the code we sent you.");
        navigate(`/verify-email?email=${encodeURIComponent(email.trim())}`);
      } else {
        toast.error(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-pink-50 via-purple-50 to-indigo-50">
      <AuthBackdrop placement="login" />
      <div className="w-full max-w-md p-8 bg-white/95 backdrop-blur rounded-2xl shadow-xl relative z-10">
        
        {/* Logo & Branding */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-20 h-20 bg-gradient-to-br from-pink-500 via-purple-500 to-indigo-500 rounded-2xl flex items-center justify-center text-white text-2xl font-bold shadow-lg mb-4">
            <span className="text-3xl">i</span>
          </div>
          <h1 className="text-2xl font-bold bg-gradient-to-r from-pink-600 via-purple-600 to-indigo-600 bg-clip-text text-transparent">
            {APP_NAME}
          </h1>
          <p className="text-sm text-gray-500 mt-1">{APP_TAGLINE}</p>
        </div>

        {/* Welcome Text */}
        <h2 className="text-xl font-semibold text-center text-gray-800 mb-6">
          Welcome Back
        </h2>

        {/* Login Form */}
        <form onSubmit={handleEmailLogin} className="space-y-4">
          <div>
            <Input
              type="text"
              inputMode="email"
              autoCapitalize="none"
              placeholder="Email or @username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-12 text-base"
              autoComplete="username"
            />
          </div>
          
          <div>
            <PasswordInput
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-12 text-base"
              autoComplete="current-password"
            />
          </div>

          <div className="text-right">
            <button
              type="button"
              onClick={() => navigate("/forgot-password")}
              className="text-sm text-purple-600 hover:text-purple-700 hover:underline"
            >
              Forgot password?
            </button>
          </div>

          <Button 
            type="submit"
            className="w-full h-12 text-base bg-gradient-to-r from-pink-500 via-purple-500 to-indigo-500 hover:from-pink-600 hover:via-purple-600 hover:to-indigo-600 transition-all"
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Signing in...
              </>
            ) : (
              "Sign In"
            )}
          </Button>
        </form>

        {/* Sign Up Link */}
        <p className="text-center mt-6 text-gray-600">
          Don't have an account?{" "}
          <span
            className="text-purple-600 font-medium cursor-pointer hover:underline"
            onClick={() => navigate("/signup")}
          >
            Create Account
          </span>
        </p>
        <button
          type="button"
          className="w-full mt-3 h-11 rounded-lg border border-purple-300 text-purple-700 font-medium hover:bg-purple-50"
          onClick={() => { rememberGuestChoice(); navigate("/shop"); }}
          data-testid="login-continue-guest"
        >
          Continue as guest
        </button>
        <BuiltBy className="mt-4" />

        {/* Phase 8 - compliance links */}
        <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-gray-500" data-testid="login-legal-links">
          <a href="/privacy" className="hover:text-purple-600">Privacy</a>
          <a href="/terms" className="hover:text-purple-600">Terms</a>
          <a href="/community-guidelines" className="hover:text-purple-600">Community Guidelines</a>
          <a href="/refund-policy" className="hover:text-purple-600">Refunds</a>
          <a href="/safety" className="hover:text-purple-600">Safety</a>
          <a href="/support" className="hover:text-purple-600">Support</a>
        </div>
      </div>
    </div>
  );
}
