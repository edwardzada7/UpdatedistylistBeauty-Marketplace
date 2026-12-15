import { supabase, createFreshSupabaseClient } from "@/lib/supabaseClient";
import { API_BASE as API_ROOT } from "@/utils/constants";

/* ===============================
   AUTH HELPERS - Supabase Client
================================ */

/**
 * Safely extract error message from any error type
 */
function getErrorMessage(error, fallback = "An error occurred") {
  if (!error) return fallback;
  if (typeof error === 'string') return error;
  if (error.message && typeof error.message === 'string') return error.message;
  if (error.error_description) return error.error_description;
  if (error.msg) return error.msg;
  return fallback;
}

/**
 * Sign up with email and password
 */
export async function signUpWithEmail({ email, password, phone, fullName, role, accountType, username }) {
  try {
    // Use a fresh client to avoid potential body stream issues
    const freshClient = createFreshSupabaseClient();
    
    const { data, error } = await freshClient.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          ...(username ? { username: username.trim().replace(/^@/, "").toLowerCase() } : {}),
          role,
          phone,
          // Phase 5 - account_type stored in auth metadata, read by ensureUserExists
          // Content Creator is a provider type, not a KYC account type: KYC stays on the Individual form.
          account_type: accountType === "creator" || accountType === "event_planner" ? "individual" : (accountType || "individual"),
          ...(accountType === "creator" || accountType === "event_planner" ? { provider_type: accountType } : {}),
        },
      },
    });

    if (error) {
      // Extract error message safely without accessing response body
      const errorMsg = error.message || error.error_description || "Failed to sign up";
      // Supabase could not email the confirmation code (SMTP/rate-limit hiccup). The account may
      // already exist, so try once to send the code again before giving up.
      if (/error sending (confirmation|signup)? ?e?mail|sending confirmation/i.test(errorMsg)) {
        await new Promise((r) => setTimeout(r, 1500));
        const retry = await freshClient.auth.resend({ type: "signup", email });
        if (!retry.error) return { user: null, session: null, emailResent: true };
        throw new Error("We couldn't send your confirmation code right now. Please wait a minute and try again, or contact support if it keeps happening.");
      }
      throw new Error(errorMsg);
    }
    return data;
  } catch (err) {
    // Avoid re-throwing objects that might have consumed body streams
    if (err instanceof Error) {
      throw err;
    }
    const msg = typeof err === 'string' ? err : (err?.message || "Failed to sign up");
    throw new Error(msg);
  }
}

/**
 * Login with email and password
 */
export async function loginWithEmail(email, password) {
  let freshClient;

  // Signing in with an @username: the server finds the account and returns a session.
  if (email && (!String(email).includes("@") || String(email).trim().startsWith("@"))) {
    const res = await fetch(`${API_ROOT}/username/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: String(email).trim(), password }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) throw new Error(body.detail || "Invalid username or password");
    const { data, error } = await supabase.auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
    if (error) throw new Error(error.message || "Could not sign you in");
    return data;
  }
  
  try {
    // Use a fresh client to avoid potential body stream issues
    freshClient = createFreshSupabaseClient();
    
    const { data, error } = await freshClient.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      // CRITICAL: Extract error message ONCE to avoid body stream issues
      // Supabase errors can have consumed response bodies - we must extract safely
      let errorMsg = "Invalid login credentials";
      
      try {
        // Prefer message first, then error_description
        if (error.message && typeof error.message === 'string') {
          errorMsg = error.message;
        } else if (error.error_description && typeof error.error_description === 'string') {
          errorMsg = error.error_description;
        } else if (error.msg && typeof error.msg === 'string') {
          errorMsg = error.msg;
        }
      } catch (extractErr) {
        // If extraction fails, use default message
        console.warn("[authService] Error extracting login error message:", extractErr);
      }
      
      throw new Error(errorMsg);
    }
    
    // Also update the main client session
    if (data?.session) {
      await supabase.auth.setSession(data.session);
    }
    
    return data;
  } catch (err) {
    // Handle errors that are already Error objects (from our throw above)
    if (err instanceof Error) {
      // Check if this is a body stream error and convert to user-friendly message
      const errMsg = err.message || "";
      if (errMsg.includes("body stream already read") || 
          errMsg.includes("Already read") ||
          errMsg.includes("Failed to execute") && errMsg.includes("Response")) {
        throw new Error("Invalid login credentials");
      }
      throw err;
    }
    
    // Safely extract message from unknown error types
    let msg = "Failed to login";
    try {
      if (typeof err === 'string') {
        msg = err;
      } else if (err && typeof err.message === 'string') {
        msg = err.message;
      }
    } catch (e) {
      // Use default message if extraction fails
    }
    
    // Check for body stream issues in the message
    if (msg.includes("body stream already read") || 
        msg.includes("Already read") ||
        (msg.includes("Failed to execute") && msg.includes("Response"))) {
      throw new Error("Invalid login credentials");
    }
    
    throw new Error(msg);
  }
}

/**
 * Send OTP to phone number
 * Uses fresh client to avoid body stream issues
 */
export async function sendSignUpOTP(phone) {
  console.log("[authService] Sending OTP to:", phone);
  
  try {
    // Use fresh client to avoid stream issues
    const freshClient = createFreshSupabaseClient();
    
    const { data, error } = await freshClient.auth.signInWithOtp({
      phone: phone,
    });

    if (error) {
      console.error("[authService] sendSignUpOTP Supabase error:", error);
      const msg = getErrorMessage(error, "Failed to send OTP");
      throw new Error(msg);
    }
    
    console.log("[authService] OTP sent successfully");
    return true;
  } catch (err) {
    console.error("[authService] sendSignUpOTP error:", err);
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(getErrorMessage(err, "Failed to send OTP"));
  }
}

/**
 * Send OTP for login
 */
export async function sendLoginOTP(phone) {
  console.log("[authService] Sending login OTP to:", phone);
  
  try {
    const freshClient = createFreshSupabaseClient();
    
    const { data, error } = await freshClient.auth.signInWithOtp({
      phone: phone,
    });

    if (error) {
      console.error("[authService] sendLoginOTP error:", error);
      throw new Error(getErrorMessage(error, "Failed to send OTP"));
    }
    
    return true;
  } catch (err) {
    console.error("[authService] sendLoginOTP error:", err);
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(getErrorMessage(err, "Failed to send OTP"));
  }
}

/**
 * Verify phone OTP code
 */
export async function verifyPhoneOTP(phone, token) {
  console.log("[authService] Verifying OTP for:", phone);
  
  try {
    // Use main client for verification to maintain session
    const { data, error } = await supabase.auth.verifyOtp({
      phone: phone,
      token: token,
      type: "sms",
    });

    if (error) {
      console.error("[authService] verifyPhoneOTP error:", error);
      throw new Error(getErrorMessage(error, "Invalid OTP code"));
    }
    
    console.log("[authService] OTP verified successfully");
    return data;
  } catch (err) {
    console.error("[authService] verifyPhoneOTP error:", err);
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(getErrorMessage(err, "Failed to verify OTP"));
  }
}

/**
 * Confirm a new account with the code emailed at sign up (creates the session on success).
 */
export async function verifySignupCode(email, token) {
  const { data, error } = await supabase.auth.verifyOtp({ email, token: String(token).trim(), type: "signup" });
  if (error) throw new Error(getErrorMessage(error, "That code is wrong or has expired"));
  return data;
}

/**
 * Email a fresh sign-up code.
 */
export async function resendSignupCode(email) {
  const { error } = await supabase.auth.resend({ type: "signup", email });
  if (error) throw new Error(getErrorMessage(error, "Could not send a new code"));
}

/**
 * Send password reset email
 */
export async function resetPassword(email) {
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    
    if (error) {
      throw new Error(getErrorMessage(error, "Failed to send reset email"));
    }
    return true;
  } catch (err) {
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(getErrorMessage(err, "Failed to send reset email"));
  }
}

/**
 * Finish a password reset: check the code from the email, then set the new password.
 */
export async function confirmPasswordReset(email, code, newPassword) {
  const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "recovery" });
  if (error) throw new Error(getErrorMessage(error, "That code is wrong or has expired"));
  const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
  if (updateError) throw new Error(getErrorMessage(updateError, "Could not set the new password"));
  return true;
}

/**
 * Get current authenticated user and their profile data
 */
export async function getCurrentUser() {
  try {
    const { data, error } = await supabase.auth.getUser();
    
    if (error) {
      if (!error.message?.includes('session missing')) {
        console.error("[authService] getUser error:", error);
      }
      return null;
    }
    
    const user = data?.user ?? null;
    if (!user) return null;
    
    // Fetch user profile from backend
    try {
      const API_BASE = process.env.REACT_APP_BACKEND_URL || '';
      const response = await fetch(`${API_BASE}/api/users/by-auth/${user.id}`);
      
      if (response.ok) {
        const userData = await response.json();
        return { user, userData };
      }
      return { user, userData: null };
    } catch (fetchError) {
      console.error("[authService] Error fetching user data:", fetchError);
      return { user, userData: null };
    }
  } catch (err) {
    console.error("[authService] getCurrentUser error:", err);
    return null;
  }
}

/**
 * Subscribe to auth state changes
 */
export function onAuthStateChange(callback) {
  return supabase.auth.onAuthStateChange(callback);
}

/**
 * Sign out current user
 */
export async function signOut() {
  try {
    await supabase.auth.signOut();
  } catch (err) {
    console.error("[authService] signOut error:", err);
  }
}

/**
 * Update user phone number
 */
export async function updateUserPhone(phone) {
  try {
    const { data, error } = await supabase.auth.updateUser({
      phone: phone,
    });

    if (error) {
      throw new Error(getErrorMessage(error, "Failed to update phone"));
    }
    return data;
  } catch (err) {
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(getErrorMessage(err, "Failed to update phone"));
  }
}
