import { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import {
  getCurrentUser,
  onAuthStateChange,
  signOut as authSignOut,
} from "@/services/authService";
import api, { usersAPI, stylistsAPI } from "@/services/api";
import LoadingSpinner from "@/components/LoadingSpinner";

const AuthContext = createContext(null);

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);           // Supabase auth user
  const [userData, setUserData] = useState(null);   // User data from our backend
  const [providerData, setProviderData] = useState(null); // Provider/stylist profile if exists
  const [loading, setLoading] = useState(true);
  const initialLoadDone = useRef(false);
  // Keep the old object when nothing changed so screens don't refetch on every quiet refresh.
  const keepIfSame = (next) => (prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);

  /**
   * Get display name from userData or user metadata
   */
  const getDisplayName = useCallback(() => {
    // Try userData first
    if (userData?.name) return userData.name;
    // Try Supabase user metadata
    if (user?.user_metadata?.full_name) return user.user_metadata.full_name;
    // Try email prefix
    if (userData?.email) return userData.email.split('@')[0];
    if (user?.email) return user.email.split('@')[0];
    return "User";
  }, [user, userData]);

  /**
   * Get user role (user or stylist)
   */
  const getRole = useCallback(() => {
    // Check userData first
    if (userData?.role) return userData.role;
    // Check user metadata
    if (user?.user_metadata?.role) return user.user_metadata.role;
    return "user";
  }, [user, userData]);

  /**
   * Check if user is a provider (stylist)
   */
  const isProvider = useCallback(() => {
    const role = getRole();
    return role === "stylist" || role === "provider";
  }, [getRole]);

  /**
   * Create user in backend if doesn't exist
   * Phase 6 - If backend returns 410 Gone, the account was soft-deleted
   *           upstream. Force sign-out and route the visitor to /login.
   */
  const ensureUserExists = async (authUser) => {
    if (!authUser) return null;
    
    try {
      // Try to get existing user
      const response = await usersAPI.getByAuthId(authUser.id);
      return response.data;
    } catch (error) {
      // Phase 6 - account was deleted, force sign-out + redirect
      if (error.response?.status === 410) {
        console.warn("[AuthContext] Account is deleted (410). Signing out.");
        try {
          await authSignOut();
        } catch (_) { /* ignore */ }
        if (typeof window !== "undefined") {
          // Hard reload to clear all in-memory auth state cleanly
          window.location.replace("/login?reason=account_deleted");
        }
        return null;
      }
      // User doesn't exist, create one
      if (error.response?.status === 404) {
        const newUserData = {
          auth_id: authUser.id,
          name: authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'User',
          email: authUser.email,
          phone: authUser.user_metadata?.phone || null,
          role: authUser.user_metadata?.role || 'user',
          phone_verified: false,
          // Phase 5 - persist account_type from signup metadata
          account_type: authUser.user_metadata?.account_type || 'individual',
        };
        
        try {
          const createResponse = await usersAPI.create(newUserData);
          console.log("[AuthContext] Created new user:", createResponse.data);
          // Username chosen on the sign-up form (best effort; they can claim one later from Profile)
          const wanted = authUser.user_metadata?.username;
          if (wanted) { try { await api.post("/username/claim", { username: wanted }); } catch (_) { /* taken or reserved: skip */ } }
          return createResponse.data;
        } catch (createError) {
          console.error("[AuthContext] Failed to create user:", createError);
          return null;
        }
      }
      console.error("[AuthContext] Error fetching user:", error);
      return null;
    }
  };

  /**
   * Ensure provider profile exists for stylist users
   */
  const ensureProviderExists = async (userRecord) => {
    if (!userRecord || (userRecord.role !== 'stylist' && userRecord.role !== 'provider')) {
      return null;
    }
    
    try {
      // Try to get existing provider profile
      const response = await stylistsAPI.getById(userRecord.id);
      return response.data;
    } catch (error) {
      // Provider profile doesn't exist, create one
      if (error.response?.status === 404) {
        try {
          const registerResponse = await stylistsAPI.register(userRecord.id, 0, null, null);
          console.log("[AuthContext] Created provider profile:", registerResponse.data);
          return registerResponse.data?.provider || null;
        } catch (regError) {
          console.error("[AuthContext] Failed to create provider:", regError);
          return null;
        }
      }
      console.error("[AuthContext] Error fetching provider:", error);
      return null;
    }
  };

  /**
   * Load user and related data
   */
  const loadUser = useCallback(async () => {
    try {
      // Only the very first load shows the full-screen spinner. Later refreshes (token refresh,
      // tab focus, profile edits) update quietly in the background so pages don't remount.
      if (!initialLoadDone.current) setLoading(true);
      const result = await getCurrentUser();

      if (result?.user) {
        setUser(keepIfSame(result.user));
        
        // Ensure user exists in backend and get/create their record
        let userRecord = result.userData;
        if (!userRecord) {
          userRecord = await ensureUserExists(result.user);
        }
        setUserData(keepIfSame(userRecord));
        
        // If user is a provider, ensure provider profile exists
        if (userRecord && (userRecord.role === "stylist" || userRecord.role === "provider")) {
          let provider = await ensureProviderExists(userRecord);
          // Signed up as a Content Creator: record it once on the provider profile.
          const metaType = result.user?.user_metadata?.provider_type;
          if (provider && (metaType === "creator" || metaType === "event_planner") && provider.provider_type !== metaType) {
            try {
              await api.put("/me/account-type", { account_type: metaType });
              provider = { ...provider, provider_type: metaType };
            } catch (e) {
              console.warn("[AuthContext] could not mark creator:", e);
            }
          }
          setProviderData(keepIfSame(provider));
        } else {
          setProviderData(null);
        }
      } else {
        setUser(null);
        setUserData(null);
        setProviderData(null);
      }
    } catch (e) {
      console.error("Auth load error:", e);
      setUser(null);
      setUserData(null);
      setProviderData(null);
    } finally {
      initialLoadDone.current = true;
      setLoading(false);
    }
  }, []);

  /**
   * Refresh user data
   */
  const refreshUser = useCallback(async () => {
    await loadUser();
  }, [loadUser]);

  useEffect(() => {
    loadUser();

    const { data: listener } = onAuthStateChange((event) => {
      // Token refreshes and the initial-session echo don't change who is signed in.
      if (event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") return;
      loadUser();
    });

    return () => {
      listener?.subscription?.unsubscribe();
    };
  }, [loadUser]);

  const signOut = async () => {
    await authSignOut();
    setUser(null);
    setUserData(null);
    setProviderData(null);
  };

  if (loading) {
    return <LoadingSpinner fullScreen message="Loading your profile..." />;
  }

  const displayName = getDisplayName();
  const role = getRole();

  return (
    <AuthContext.Provider
      value={{
        user,
        userData,
        providerData,
        signOut,
        refreshUser,
        isAuthenticated: !!user,
        loading,
        
        // Display helpers
        displayName,
        role,
        isProvider: isProvider(),
        
        // Phone verification bypassed
        needsPhoneVerification: false,
        isPhoneVerified: true,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
