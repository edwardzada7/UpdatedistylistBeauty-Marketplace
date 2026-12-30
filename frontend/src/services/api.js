import { supabase } from "@/lib/supabaseClient";
import axios from "axios";
import { API_BASE } from "@/utils/constants";

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    "Content-Type": "application/json",
  },
});

// Add request interceptor for auth (Phase 2)
api.interceptors.request.use(
  async (config) => {
    // Send the signed-in user's Supabase access token so protected endpoints can identify them.
    try {
      if (!config.headers?.Authorization) {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (token) config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (e) {
      // Not signed in (public pages, admin): continue without a token.
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Add response interceptor for error handling
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    // A bare "Network Error" (no reply at all) is usually a dropped connection or a server restart.
    // Brief server hiccups (500/502/503/504) on reads are retried once too. Retry reads once so the person doesn't see a scary message for a blip.
    const cfg = error.config;
    const st = error.response?.status;
    if ((!error.response || [500, 502, 503, 504].includes(st)) && cfg && (cfg.method || "get").toLowerCase() === "get" && !cfg.__retried) {
      cfg.__retried = true;
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return api.request(cfg);
    }
    // FastAPI validation errors come back as a list of objects. Toasts and labels expect text, and
    // putting an object on screen blanks the whole page, so turn any non-text detail into a sentence here.
    const d = error.response?.data?.detail;
    if (d !== undefined && typeof d !== "string") {
      error.response.data.detail = Array.isArray(d)
        ? d.map((x) => (x && x.msg ? `${(x.loc || []).slice(1).join(".") || "value"}: ${x.msg}` : String(x))).join("; ")
        : (d && d.message) || JSON.stringify(d);
    }
    if (error.response?.status === 401) {
      // Handle unauthorized (Phase 2)
      console.log("Unauthorized access");
    }
    return Promise.reject(error);
  }
);

// ==================== USERS API ====================

export const usersAPI = {
  getAll: () => api.get("/users"),
  getById: (id) => api.get(`/users/${id}`),
  getByAuthId: (authId) => api.get(`/users/by-auth/${authId}`),
  create: (data) => api.post("/users", data),
  update: (id, data) => api.put(`/users/${id}`, data),
  delete: (id) => api.delete(`/users/${id}`),
  // Phase 6 - Soft-delete the authenticated user's account
  deleteCheck: () => api.get(`/me/delete-check`),
  deleteAccount: (authId, confirmationPhrase) =>
    api.post(`/users/delete-account`, {
      auth_id: authId,
      confirmation_phrase: confirmationPhrase,
    }),
};

// ==================== STYLISTS API ====================

export const stylistsAPI = {
  getAll: (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.verifiedOnly) queryParams.append("verified_only", "true");
    if (params.premiumOnly) queryParams.append("premium_only", "true");
    if (params.sortBy) queryParams.append("sort_by", params.sortBy);
    
    return api.get(`/stylists${queryParams.toString() ? `?${queryParams}` : ""}`);
  },
  getById: (userId) => api.get(`/stylists/${userId}`),
  create: (data) => api.post("/stylists", data),
  update: (userId, data) => api.put(`/stylists/${userId}`, data),
  delete: (userId) => api.delete(`/stylists/${userId}`),
  // Register a user as provider
  register: (userId, hourlyRate = 0, bio = null, location = null) => 
    api.post(`/providers/register?user_id=${userId}&hourly_rate=${hourlyRate}${bio ? `&bio=${encodeURIComponent(bio)}` : ''}${location ? `&location=${encodeURIComponent(location)}` : ''}`),
};

// ==================== PROVIDER SERVICES API (Enhanced Phase 1.3) ====================

export const providerServicesAPI = {
  // Get all services for a provider
  getByProviderId: (providerId, activeOnly = false) => 
    api.get(`/provider-services/${providerId}${activeOnly ? '?active_only=true' : ''}`),
  
  // Create/update a single service
  create: (data) => api.post("/provider-services", data),
  
  // Update a specific service
  update: (serviceId, data) => api.put(`/provider-services/${serviceId}`, data),
  
  // Bulk toggle services for a provider
  toggleServices: (providerId, services) => 
    api.post(`/provider-services/toggle/${providerId}`, { services }),
  
  // Delete a service
  delete: (serviceId) => api.delete(`/provider-services/${serviceId}`),
};

// ==================== SERVICE CATALOG API ====================

export const catalogAPI = {
  // Get all service categories
  getCategories: () => api.get("/catalog/categories"),
  
  // Get a specific category with services
  getCategory: (categoryId) => api.get(`/catalog/categories/${categoryId}`),
  
  // Get all services (parent-level)
  getServices: () => api.get("/catalog/services"),
  
  // Get a specific service with sub-services
  getService: (serviceId) => api.get(`/catalog/services/${serviceId}`),
  
  // Get all sub-services (flat list)
  getAllSubServices: () => api.get("/catalog/sub-services"),
  
  // Get sub-services by parent service
  getSubServicesByService: (serviceId) => api.get(`/catalog/sub-services/${serviceId}`),
};

// ==================== PROVIDERS API (Phase 1.4) ====================

export const servicesAPI = {
  popular: (limit = 8) => api.get(`/services/popular?limit=${limit}`),
};

export const providersAPI = {
  openNow: (ids) => api.get(`/providers/open-now?ids=${encodeURIComponent(ids)}`),
  // Get providers with active services (for user browsing)
  getWithServices: (filters = {}) => {
    const queryParams = new URLSearchParams();
    if (filters.categoryId) queryParams.append("category_id", filters.categoryId);
    if (filters.serviceId) queryParams.append("service_id", filters.serviceId);
    if (filters.city) queryParams.append("city", filters.city);
    if (filters.minPrice) queryParams.append("min_price", filters.minPrice);
    if (filters.maxPrice) queryParams.append("max_price", filters.maxPrice);
    if (filters.lat != null) queryParams.append("lat", filters.lat);
    if (filters.lng != null) queryParams.append("lng", filters.lng);
    if (filters.areaId) queryParams.append("area_id", filters.areaId);
    if (filters.sort) queryParams.append("sort", filters.sort);
    if (filters.country) queryParams.append("country", filters.country);
    if (filters.include_new) queryParams.append("include_new", "true");
    
    return api.get(`/providers/with-services${queryParams.toString() ? `?${queryParams}` : ""}`);
  },
  
  // Get full provider profile for booking
  getFullProfile: (providerId) => api.get(`/providers/${providerId}/full-profile`),
  
  // Register as provider
  register: (userId, hourlyRate = 0, bio = null, location = null) => 
    api.post(`/providers/register?user_id=${userId}&hourly_rate=${hourlyRate}${bio ? `&bio=${encodeURIComponent(bio)}` : ''}${location ? `&location=${encodeURIComponent(location)}` : ''}`),
  
  // ==================== AVAILABILITY API (Phase 2.1) ====================
  
  // Get provider availability (weekly, exceptions, rules)
  getAvailability: (providerId) => api.get(`/providers/${providerId}/availability`),
  
  // Set weekly availability
  setWeeklyAvailability: (providerId, weekly) => 
    api.post(`/providers/${providerId}/availability`, { weekly }),
  
  // Set exceptions
  setExceptions: (providerId, exceptions) => 
    api.post(`/providers/${providerId}/exceptions`, { exceptions }),
  
  // Set booking rules
  setRules: (providerId, rules) => 
    api.post(`/providers/${providerId}/rules`, rules),
  
  // Get available slots for a date
  getAvailableSlots: (providerId, date, serviceDuration) => 
    api.get(`/providers/${providerId}/available-slots?date=${date}&service_duration=${serviceDuration}`),
  
  // Get provider dashboard metrics (wallet balances, earnings, transactions)
  getDashboardMetrics: (authId) => 
    api.get(`/providers/dashboard-metrics?auth_id=${authId}`),
};

// ==================== BOOKINGS API (Phase 2.1 + 2.2 + 2.3) ====================

export const bookingsAPI = {
  // Create a booking - now accepts customer_auth_id (UUID)
  create: (data) => api.post("/bookings", data),
  // Reschedule: state, open slots, propose, answer
  rescheduleState: (id) => api.get(`/bookings/${id}/reschedule`),
  rescheduleSlots: (id, date) => api.get(`/bookings/${id}/reschedule/slots`, { params: { date } }),
  reschedulePropose: (id, data) => api.post(`/bookings/${id}/reschedule`, data),
  rescheduleRespond: (id, action) => api.post(`/bookings/${id}/reschedule/respond`, { action }),

  // Distance, range and travel fee for a home visit
  homeQuote: (data) => api.post("/bookings/home-quote", data),
  geocodeAddress: (address) => api.post("/geocode/address", { address }),
  
  // Get bookings with filters (enhanced for Phase 2.2)
  list: (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.role) queryParams.append("role", params.role);
    if (params.authId) queryParams.append("auth_id", params.authId);
    if (params.providerId) queryParams.append("provider_id", params.providerId);
    if (params.customerId) queryParams.append("customer_id", params.customerId);
    if (params.status) queryParams.append("status", params.status);
    if (params.date) queryParams.append("date", params.date);
    if (params.dateFrom) queryParams.append("date_from", params.dateFrom);
    if (params.dateTo) queryParams.append("date_to", params.dateTo);
    return api.get(`/bookings${queryParams.toString() ? `?${queryParams}` : ""}`);
  },
  
  // Legacy method for backward compatibility
  getAll: (filters = {}) => {
    const queryParams = new URLSearchParams();
    if (filters.providerId) queryParams.append("provider_id", filters.providerId);
    if (filters.customerId) queryParams.append("customer_id", filters.customerId);
    if (filters.status) queryParams.append("status", filters.status);
    if (filters.date) queryParams.append("date", filters.date);
    return api.get(`/bookings${queryParams.toString() ? `?${queryParams}` : ""}`);
  },
  
  // Get a single booking with full details
  getById: (bookingId, role = null) => {
    const queryParams = new URLSearchParams();
    if (role) queryParams.append("role", role);
    return api.get(`/bookings/${bookingId}${queryParams.toString() ? `?${queryParams}` : ""}`);
  },
  
  // Update booking status with role validation
  updateStatus: (bookingId, status, role = null, authId = null) => {
    const queryParams = new URLSearchParams();
    queryParams.append("status", status);
    if (role) queryParams.append("role", role);
    if (authId) queryParams.append("auth_id", authId);
    return api.put(`/bookings/${bookingId}?${queryParams}`);
  },
  
  // Get provider metrics (booking counts)
  getProviderMetrics: (authId) => api.get(`/providers/metrics?auth_id=${authId}`),
  
  // ==================== BOOKING CHAT API (Phase 2C) ====================
  
  // Get chat messages for a booking
  getChat: (bookingId, authId, limit = 50, offset = 0) => 
    api.get(`/bookings/${bookingId}/chat?auth_id=${authId}&limit=${limit}&offset=${offset}`),
  
  // Send a chat message
  sendChatMessage: (bookingId, authId, message) => 
    api.post(`/bookings/${bookingId}/chat`, { auth_id: authId, message }),
  
  // Mark chat messages as read
  markChatRead: (bookingId, authId) => 
    api.post(`/bookings/${bookingId}/chat/mark-read`, { auth_id: authId }),

  // ==================== BOOKING LIFECYCLE ====================
  cancelPolicy: (bookingId, authId) =>
    api.get(`/bookings/${bookingId}/cancel-policy?auth_id=${authId}`),

  customerConfirm: (bookingId, authId, completed, reason = null) =>
    api.post(`/bookings/${bookingId}/customer-confirm`, { auth_id: authId, completed, reason }),

  dismissReviewPrompt: (authId, bookingId) =>
    api.post("/booking-actions/dismiss-review", { auth_id: authId, booking_id: bookingId }),

  pendingActions: (authId, role) =>
    api.get(`/booking-actions/pending?auth_id=${authId}&role=${role}`),

  // ==================== NO-SHOW HYBRID FLOW ====================
  reportNoShow: (bookingId, authId, reason = null) =>
    api.post(`/bookings/${bookingId}/no-show/report`, { auth_id: authId, reason }),

  confirmNoShow: (bookingId, authId) =>
    api.post(`/bookings/${bookingId}/no-show/confirm`, { auth_id: authId }),

  disputeNoShow: (bookingId, authId, reason = null) =>
    api.post(`/bookings/${bookingId}/no-show/dispute`, { auth_id: authId, reason }),
};

// ==================== WALLETS API ====================

export const walletsAPI = {
  getAll: () => api.get("/wallets"),
  getById: (id) => api.get(`/wallets/${id}`),
  getByAuthId: (authId) => api.get(`/wallets/by-auth/${authId}`),
  create: (data) => api.post("/wallets", data),
  update: (id, data) => api.put(`/wallets/${id}`, data),
  topUp: (id, amount) => api.post(`/wallets/${id}/topup?amount=${amount}`),
  delete: (id) => api.delete(`/wallets/${id}`),
  // Phase 2.2 - Enhanced wallet endpoints
  getMyWallet: (authId) => api.get(`/wallet/me?auth_id=${authId}`),
  getTransactions: (authId, limit = 50, category = null) => {
    const qp = new URLSearchParams();
    qp.append("auth_id", authId);
    qp.append("limit", String(limit));
    if (category) qp.append("category", category);
    return api.get(`/wallet/transactions?${qp.toString()}`);
  },
  // Diagnostic: compare stored balance vs computed-from-transactions
  getMyWalletComputed: (authId) => api.get(`/wallet/me/computed?auth_id=${authId}`),
};

// ==================== WITHDRAWALS API (Phase A) ====================

export const withdrawalsAPI = {
  // Request a withdrawal
  request: (authId, data) => api.post(`/withdrawals/request?auth_id=${authId}`, data),
  
  // Get my withdrawal requests
  getMyRequests: (authId, limit = 50) => 
    api.get(`/withdrawals/me?auth_id=${authId}&limit=${limit}`),
};

// ==================== PAYMENTS API (Flutterwave for wallet top-up only) ====================
// Note: Paystack endpoints (/payments/paystack/initialize, /payments/paystack/verify)
// remain available on the backend as a dormant fallback. To roll back, change the
// two URLs below from /flutterwave/ to /paystack/ - no other change required.

export const paymentsAPI = {
  // Initialize a Flutterwave payment (ONLY for wallet top-up).
  // `data` shape: { amount, email, purpose: "wallet_topup", name?, phone?, redirect_url? }
  initialize: (data) => api.post("/payments/flutterwave/initialize", data),

  // Verify a payment by reference (our tx_ref).
  // Optionally accepts transactionId (Flutterwave's numeric id, also passed back
  // in the redirect query string as `transaction_id`).
  verify: (reference, transactionId = null) => {
    const qs = new URLSearchParams({ reference: reference || "" });
    if (transactionId) qs.set("transaction_id", transactionId);
    return api.get(`/payments/flutterwave/verify?${qs.toString()}`);
  },

  // Pay for a booking using wallet balance (wallet-based payment - unchanged)
  payWithWallet: (bookingId, authId) =>
    api.post(`/bookings/${bookingId}/pay-with-wallet?auth_id=${authId}`),
};

// ==================== NOTIFICATIONS API (Phase 2B) ====================

export const notificationsAPI = {
  // Get user's notifications
  getAll: (authId, unreadOnly = false, limit = 50, offset = 0) => 
    api.get(`/notifications/me?auth_id=${authId}&unread_only=${unreadOnly}&limit=${limit}&offset=${offset}`),
  
  // Get unread count
  getUnreadCount: (authId) => api.get(`/notifications/unread-count?auth_id=${authId}`),
  
  // Mark notifications as read
  markRead: (authId, ids) => api.post("/notifications/mark-read", { auth_id: authId, notification_ids: ids }),
  
  // Mark all as read
  markAllRead: (authId) => api.post("/notifications/mark-read", { auth_id: authId, mark_all: true }),
};

// ==================== CHAT API (Phase 2C) ====================

export const chatAPI = {
  // Get total unread chat count across all bookings
  getUnreadCount: (authId) => api.get(`/chat/unread-count?auth_id=${authId}`),
};

// ==================== REVIEWS API (Phase 3) ====================

export const reviewsAPI = {
  // Create a review for a booking
  create: (authId, data) => api.post(`/reviews?auth_id=${authId}`, data),
  
  // Get reviews for a provider with aggregates
  getProviderReviews: (providerAuthId, limit = 20, offset = 0) => 
    api.get(`/providers/${providerAuthId}/reviews?limit=${limit}&offset=${offset}`),
  
  // Get my reviews (as customer or provider)
  getMyReviews: (authId, role, limit = 50, offset = 0) => 
    api.get(`/reviews/me?auth_id=${authId}&role=${role}&limit=${limit}&offset=${offset}`),
  
  // Get review for a specific booking
  getByBooking: (bookingId, authId) => 
    api.get(`/reviews/by-booking/${bookingId}?auth_id=${authId}`),
  
  // Provider reply to a review
  reply: (reviewId, authId, data) => 
    api.post(`/reviews/${reviewId}/reply?auth_id=${authId}`, data),
};

// ==================== UTILITY API ====================

export const utilityAPI = {
  testConnection: () => api.get("/test-connection"),
  getInfo: () => api.get("/"),
};

// ==================== FEED API (Phase 4 - Social Feed Lite) ====================

export const feedAPI = {
  // Boosted posts to mix into the feed (labelled Sponsored)
  sponsored: (authId, limit = 3) => api.get("/feed/sponsored", { params: { limit, ...(authId ? { auth_id: authId } : {}) } }),

  // One post (used by shared links)
  get: (postId, authId) => api.get(`/feed/posts/${encodeURIComponent(postId)}`, { params: authId ? { auth_id: authId } : {} }),

  // Public listing (newest first). authId optional → enables liked_by_me flag.
  list: (authId, limit = 20, offset = 0) => {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (authId) qs.append("auth_id", authId);
    return api.get(`/feed/posts?${qs.toString()}`);
  },

  // Posts for a single provider (for portfolio section)
  listByProvider: (providerId, authId, limit = 20, offset = 0) => {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (authId) qs.append("auth_id", authId);
    return api.get(`/feed/posts/by-provider/${providerId}?${qs.toString()}`);
  },

  get: (postId, authId) =>
    api.get(`/feed/posts/${postId}${authId ? `?auth_id=${authId}` : ""}`),

  // Provider creates a post (image_url + optional caption)
  create: (authId, data) => api.post(`/feed/posts?auth_id=${authId}`, data),

  // Owner updates caption / soft-deletes
  update: (postId, authId, data) =>
    api.put(`/feed/posts/${postId}?auth_id=${authId}`, data),

  remove: (postId, authId, hard = false) =>
    api.delete(`/feed/posts/${postId}?auth_id=${authId}&hard=${hard}`),

  like: (postId, authId) =>
    api.post(`/feed/posts/${postId}/like?auth_id=${authId}`),

  unlike: (postId, authId) =>
    api.delete(`/feed/posts/${postId}/like?auth_id=${authId}`),

  comments: (postId, limit = 50, offset = 0) =>
    api.get(`/feed/posts/${postId}/comments?limit=${limit}&offset=${offset}`),

  addComment: (postId, authId, content) =>
    api.post(`/feed/posts/${postId}/comments?auth_id=${authId}`, { content }),
};

// ==================== ADMIN API (Phase 4 - Admin Dashboard) ====================
// All requests must include `X-ADMIN-KEY` header (read from sessionStorage in
// admin screens). We pass headers per-call so we never mutate the global axios.

const withAdminKey = (adminKey) => ({
  headers: { "X-ADMIN-KEY": adminKey },
});

export const feedbackAPI = {
  send: (payload) => api.post("/feedback", payload),
  given: (refType, refId) => api.get("/feedback/given", { params: { ref_type: refType, ref_id: refId } }),
  admin: {
    list: (k, params = {}) => api.get("/admin/feedback", { ...withAdminKey(k), params }),
    summary: (k) => api.get("/admin/feedback/summary", withAdminKey(k)),
    update: (k, id, payload) => api.patch(`/admin/feedback/${id}`, payload, withAdminKey(k)),
  },
};

// Boosts and Pro subscription (purchases happen on the web only)
export const promoAPI = {
  plans: () => api.get("/promo/plans"),
  sponsored: (params = {}) => api.get("/promo/sponsored", { params }),
  me: () => api.get("/promo/me"),
  targets: () => api.get("/promo/my-targets"),
  checkout: (payload) => api.post("/promo/checkout", payload),
  verify: (reference) => api.get("/promo/verify", { params: { reference } }),
};

export const adminAPI = {
  promo: {
    overview: (adminKey) => api.get("/admin/promo/overview", withAdminKey(adminKey)),
    updatePlan: (adminKey, id, payload) => api.put(`/admin/promo/plans/${id}`, payload, withAdminKey(adminKey)),
    cancel: (adminKey, id) => api.post(`/admin/promo/promotions/${id}/cancel`, {}, withAdminKey(adminKey)),
  },
  stats: (adminKey) => api.get("/admin/stats", withAdminKey(adminKey)),
  recentBookings: (adminKey, limit = 20, statusFilter = null) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (statusFilter) qs.append("status", statusFilter);
    return api.get(`/admin/recent-bookings?${qs.toString()}`, withAdminKey(adminKey));
  },
  metrics: (adminKey, days = 7) => api.get(`/admin/metrics?days=${days}`, withAdminKey(adminKey)),
  recentPayments: (adminKey, limit = 20) =>
    api.get(`/admin/recent-payments?limit=${limit}`, withAdminKey(adminKey)),
  reportedNoShows: (adminKey, limit = 20) =>
    api.get(`/admin/reported-no-shows?limit=${limit}`, withAdminKey(adminKey)),
  providers: (adminKey, limit = 50, offset = 0, search = "") => {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (search) qs.append("search", search);
    return api.get(`/admin/providers?${qs.toString()}`, withAdminKey(adminKey));
  },
  users: (adminKey, limit = 50, offset = 0, search = "") => {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (search) qs.append("search", search);
    return api.get(`/admin/users?${qs.toString()}`, withAdminKey(adminKey));
  },
  userDetail: (adminKey, authId) => api.get(`/admin/users/${authId}`, withAdminKey(adminKey)),
  moderate: (adminKey, accountType, authId, payload) =>
    api.post(`/admin/${accountType}/${authId}/moderation`, payload, withAdminKey(adminKey)),
  feedPosts: {
    list: (adminKey, statusFilter = "all", limit = 100, offset = 0) => {
      const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (statusFilter) qs.append("status_filter", statusFilter);
      return api.get(`/admin/feed-posts?${qs.toString()}`, withAdminKey(adminKey));
    },
    update: (adminKey, postId, payload) =>
      api.put(`/admin/feed-posts/${postId}`, payload, withAdminKey(adminKey)),
  },
  // Announcements (in-app notification + push) to all users, customers or providers
  broadcast: {
    preview: (adminKey, audience) => api.get(`/admin/broadcast/preview?audience=${audience}`, withAdminKey(adminKey)),
    send: (adminKey, payload) => api.post("/admin/broadcast", payload, withAdminKey(adminKey)),
    history: (adminKey) => api.get("/admin/broadcasts", withAdminKey(adminKey)),
  },
  // iStylist Official: admin-created feed posts and platform-owned shop products
  official: {
    upload: (adminKey, payload) => api.post("/admin/official/upload", payload, withAdminKey(adminKey)),
    createPost: (adminKey, payload) => api.post("/admin/official/feed-posts", payload, withAdminKey(adminKey)),
    products: (adminKey) => api.get("/admin/official/products", withAdminKey(adminKey)),
    createProduct: (adminKey, payload) => api.post("/admin/official/products", payload, withAdminKey(adminKey)),
    updateListing: (adminKey, listingId, payload) =>
      api.put(`/admin/official/listings/${listingId}`, payload, withAdminKey(adminKey)),
  },
  alerts: {
    list: (k) => api.get("/admin/alerts", withAdminKey(k)),
    count: (k) => api.get("/admin/alerts/count", withAdminKey(k)),
    read: (k, id) => api.post(`/admin/alerts/${id}/read`, {}, withAdminKey(k)),
    readAll: (k) => api.post("/admin/alerts/read-all", {}, withAdminKey(k)),
  },
  payoutAccounts: {
    list: (k, params) => api.get(`/admin/payout-accounts${params?.mismatch ? "?mismatch=true" : ""}`, withAdminKey(k)),
  },
  eventPayments: {
    list: (k, status) => api.get(`/admin/event-payments${status ? `?status=${status}` : ""}`, withAdminKey(k)),
    release: (k, id) => api.post(`/admin/event-payments/${id}/release`, {}, withAdminKey(k)),
    ready: (k) => api.get(`/admin/event-payments/ready`, withAdminKey(k)),
    settle: (k, body) => api.post(`/admin/event-payments/settle`, body, withAdminKey(k)),
    refund: (k, id) => api.post(`/admin/event-payments/${id}/refund`, {}, withAdminKey(k)),
  },
  dropship: {
    suppliers: (k) => api.get("/admin/dropship/suppliers", withAdminKey(k)),
    saveSupplier: (k, id, payload) => (id ? api.put(`/admin/dropship/suppliers/${id}`, payload, withAdminKey(k)) : api.post("/admin/dropship/suppliers", payload, withAdminKey(k))),
    products: (k) => api.get("/admin/dropship/products", withAdminKey(k)),
    createProduct: (k, payload) => api.post("/admin/dropship/products", payload, withAdminKey(k)),
    updateProduct: (k, id, payload) => api.put(`/admin/dropship/products/${id}`, payload, withAdminKey(k)),
    orders: (k, state) => api.get(`/admin/dropship/orders${state ? `?state=${state}` : ""}`, withAdminKey(k)),
    orderAction: (k, id, payload) => api.patch(`/admin/dropship/orders/${id}`, payload, withAdminKey(k)),
    balances: (k) => api.get("/admin/dropship/balances", withAdminKey(k)),
    items: (k, supplierId, state) => api.get(`/admin/dropship/items?${supplierId != null ? `supplier_id=${supplierId}&` : ""}${state ? `state=${state}` : ""}`, withAdminKey(k)),
    pay: (k, payload) => api.post("/admin/dropship/items/pay", payload, withAdminKey(k)),
  },
  shopServices: {
    list: (adminKey, statusFilter = "all", limit = 100, offset = 0) => {
      const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (statusFilter) qs.append("status_filter", statusFilter);
      return api.get(`/admin/shop-services?${qs.toString()}`, withAdminKey(adminKey));
    },
    update: (adminKey, serviceId, payload) =>
      api.put(`/admin/shop-services/${serviceId}`, payload, withAdminKey(adminKey)),
  },
  // Existing endpoint (kept for reuse from the new dashboard)
  withdrawals: (adminKey, statusFilter = null, limit = 50, offset = 0) => {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (statusFilter) qs.append("status", statusFilter);
    return api.get(`/admin/withdrawals?${qs.toString()}`, withAdminKey(adminKey));
  },
  // Phase 6 - list soft-deleted users
  deletedUsers: (adminKey, limit = 100, offset = 0) => {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    return api.get(`/admin/users/deleted?${qs.toString()}`, withAdminKey(adminKey));
  },
};

// ==================== STAFF API (Phase 4 - Multi-Staff) ====================

export const staffAPI = {
  // Owner-side
  listMine: (authId, includeInactive = true) =>
    api.get(`/staff/me?auth_id=${authId}&include_inactive=${includeInactive}`),
  create: (authId, data) => api.post(`/staff?auth_id=${authId}`, data),
  update: (staffId, authId, data) => api.put(`/staff/${staffId}?auth_id=${authId}`, data),
  remove: (staffId, authId, hard = false) =>
    api.delete(`/staff/${staffId}?auth_id=${authId}&hard=${hard}`),
  setServices: (staffId, authId, serviceIds) =>
    api.put(`/staff/${staffId}/services?auth_id=${authId}`, { service_ids: serviceIds }),
  setAvailability: (staffId, authId, weekly) =>
    api.put(`/staff/${staffId}/availability?auth_id=${authId}`, { weekly }),
  // Detail (used by both owner UI and customer profile)
  get: (staffId) => api.get(`/staff/${staffId}`),
  // Public-facing
  listForProvider: (providerId, activeOnly = true) =>
    api.get(`/providers/${providerId}/staff?active_only=${activeOnly}`),
  getStaffSlots: (staffId, date, serviceDuration) =>
    api.get(`/staff/${staffId}/available-slots?date=${date}&service_duration=${serviceDuration}`),
};

// ==================== PHASE 5 - KYC API ====================

export const kycAPI = {
  // User-facing
  submit: (payload) => api.post(`/kyc/submit`, payload),
  getMe: (authId) => api.get(`/kyc/me?auth_id=${encodeURIComponent(authId)}`),

  // Admin-facing (caller must pass adminKey via headers)
  listAdmin: (adminKey, statusFilter) => {
    const qs = statusFilter ? `?status_filter=${encodeURIComponent(statusFilter)}` : "";
    return api.get(`/admin/kyc${qs}`, { headers: { "X-ADMIN-KEY": adminKey } });
  },
  review: (adminKey, submissionId, action, rejectionReason, reviewerAuthId) =>
    api.put(
      `/admin/kyc/${submissionId}`,
      { action, rejection_reason: rejectionReason || null, reviewer_auth_id: reviewerAuthId || null },
      { headers: { "X-ADMIN-KEY": adminKey } }
    ),
};

// Admin certificate verification and professional consultation views.
// The backend remains authoritative for status and eligibility.
export const professionalAPI = {
  certifications: {
    list: (adminKey) => api.get("/admin/certifications", withAdminKey(adminKey)),
    get: (adminKey, certificationId) =>
      api.get(`/admin/certifications/${encodeURIComponent(certificationId)}`, withAdminKey(adminKey)),
    approve: (adminKey, certificationId) =>
      api.post(`/admin/certifications/${encodeURIComponent(certificationId)}/approve`, {}, withAdminKey(adminKey)),
    reject: (adminKey, certificationId, reason) =>
      api.post(
        `/admin/certifications/${encodeURIComponent(certificationId)}/reject`,
        { rejection_reason: reason },
        withAdminKey(adminKey)
      ),
  },
  consultations: {
    list: (adminKey) => api.get("/admin/consultations", withAdminKey(adminKey)),
    get: (adminKey, providerAuthId) =>
      api.get(`/admin/consultations/${encodeURIComponent(providerAuthId)}`, withAdminKey(adminKey)),
  },
};

// ==================== PHASE 7 - FINANCIAL SETTINGS API ====================

export const settingsAPI = {
  // Public: read withdrawal fee config for the live preview on the
  // provider withdrawal screen.
  getWithdrawalFee: () => api.get(`/settings/withdrawal-fee`),

  // Admin: read full financial settings
  adminGetFinancial: (adminKey) =>
    api.get(`/admin/settings/financial`, { headers: { "X-ADMIN-KEY": adminKey } }),

  // Admin: update withdrawal fee + min/max
  adminUpdateFinancial: (adminKey, payload) =>
    api.put(`/admin/settings/financial`, payload, { headers: { "X-ADMIN-KEY": adminKey } }),

  // Admin: fees earned and VAT to remit for a month
  feesSummary: (adminKey, month) =>
    api.get(`/admin/fees/summary`, { params: month ? { month } : {}, headers: { "X-ADMIN-KEY": adminKey } }),
};

// Fee breakdown (what a provider keeps after iStylist's fee, and the monthly earnings statement)
export const feesAPI = {
  settings: () => api.get(`/fees/settings`),
  preview: (amount, kind = "job") => api.get(`/fees/preview`, { params: { amount, kind } }),
  myStatement: (month) => api.get(`/fees/my-statement`, { params: month ? { month } : {} }),
};

// ==================== PHASE 8 LEAN - TRUST & SAFETY ====================

export const legalAPI = {
  list: () => api.get(`/legal`),
  get: (slug) => api.get(`/legal/${encodeURIComponent(slug)}`),
};

export const reportsAPI = {
  // User submits a report
  create: (payload) => api.post(`/reports`, payload),
  // Admin: list with optional filters
  adminList: (adminKey, statusFilter = null, targetType = null, limit = 100, offset = 0) => {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (statusFilter) qs.append("status_filter", statusFilter);
    if (targetType) qs.append("target_type", targetType);
    return api.get(`/admin/reports?${qs.toString()}`, { headers: { "X-ADMIN-KEY": adminKey } });
  },
  // Admin: update status / notes
  adminUpdate: (adminKey, id, payload) =>
    api.put(`/admin/reports/${id}`, payload, { headers: { "X-ADMIN-KEY": adminKey } }),
  adminDetails: (adminKey, id) => api.get(`/admin/reports/${id}/details`, { headers: { "X-ADMIN-KEY": adminKey } }),
};

export const adminPendingAPI = {
  summary: (adminKey) => api.get(`/admin/pending-summary`, { headers: { "X-ADMIN-KEY": adminKey } }),
};

export const adminEmailAPI = {
  status: (adminKey) => api.get(`/admin/email/status`, { headers: { "X-ADMIN-KEY": adminKey } }),
  test: (adminKey, to) => api.post(`/admin/email/test`, { to }, { headers: { "X-ADMIN-KEY": adminKey } }),
};

export const adminUsernameAPI = {
  list: (adminKey) => api.get(`/admin/username/reserved`, { headers: { "X-ADMIN-KEY": adminKey } }),
  reserve: (adminKey, name, note) => api.post(`/admin/username/reserve`, { name, note }, { headers: { "X-ADMIN-KEY": adminKey } }),
  remove: (adminKey, name) => api.delete(`/admin/username/reserve/${encodeURIComponent(name)}`, { headers: { "X-ADMIN-KEY": adminKey } }),
  assign: (adminKey, email, username) => api.post(`/admin/username/assign`, { email, username }, { headers: { "X-ADMIN-KEY": adminKey } }),
};

const adminHeaders = (adminKey) => ({ headers: { "X-ADMIN-KEY": adminKey } });
export const adminAdsAPI = {
  list: (k) => api.get(`/admin/ads`, adminHeaders(k)),
  create: (k, body) => api.post(`/admin/ads`, body, adminHeaders(k)),
  update: (k, id, body) => api.put(`/admin/ads/${id}`, body, adminHeaders(k)),
  remove: (k, id) => api.delete(`/admin/ads/${id}`, adminHeaders(k)),
  upload: (k, data, mime) => api.post(`/admin/ads/upload`, { data, mime }, adminHeaders(k)),
  report: (k) => api.get(`/admin/ads/report.csv`, { ...adminHeaders(k), responseType: "blob" }),
};

export const adminStaffAPI = {
  list: (k) => api.get(`/admin/staff`, adminHeaders(k)),
  add: (k, email, role) => api.post(`/admin/staff`, { email, role }, adminHeaders(k)),
  update: (k, id, body) => api.put(`/admin/staff/${id}`, body, adminHeaders(k)),
  audit: (k, limit = 100) => api.get(`/admin/audit`, { ...adminHeaders(k), params: { limit } }),
};

export const supportAPI = {
  adminDetails: (adminKey, id) => api.get(`/admin/support/tickets/${id}/details`, { headers: { "X-ADMIN-KEY": adminKey } }),
  create: (payload) => api.post(`/support/tickets`, payload),
  // Admin endpoints
  adminList: (adminKey, status) => {
    const qs = new URLSearchParams();
    if (status) qs.append("status", status);
    return api.get(`/admin/support/tickets?${qs.toString()}`, { headers: { "X-ADMIN-KEY": adminKey } });
  },
  adminUpdate: (adminKey, ticketId, authId, payload) =>
    api.put(`/admin/support/tickets/${ticketId}${authId ? `?auth_id=${authId}` : ""}`, payload, { headers: { "X-ADMIN-KEY": adminKey } }),
};

// Phase 9 - Platform Earnings
export const earningsAPI = {
  adminGet: (adminKey) =>
    api.get(`/admin/platform-earnings`, { headers: { "X-ADMIN-KEY": adminKey } }),
};

// Platform referrals are separate liabilities paid by iStylist to recipients.
export const referralAPI = {
  settings: (adminKey) => api.get(`/admin/referrals/settings`, withAdminKey(adminKey)),
  updateSetting: (adminKey, referralType, payload) =>
    api.put(`/admin/referrals/settings/${encodeURIComponent(referralType)}`, payload, withAdminKey(adminKey)),
  earnings: (adminKey, filters = {}) => {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") qs.append(key, value);
    });
    return api.get(`/admin/referrals/earnings?${qs.toString()}`, withAdminKey(adminKey));
  },
  earning: (adminKey, earningId) =>
    api.get(`/admin/referrals/earnings/${earningId}`, withAdminKey(adminKey)),
};

// Phase 9 - No-Show Dispute Resolution
export const noShowAPI = {
  adminResolve: (adminKey, payload) =>
    api.post(`/admin/no-show/resolve`, payload, { headers: { "X-ADMIN-KEY": adminKey } }),
};

// Phase 9 - Copyright Complaints
export const copyrightAPI = {
  submit: (payload, authId = null) => {
    const qs = authId ? `?auth_id=${authId}` : "";
    return api.post(`/copyright/report${qs}`, payload);
  },
  adminList: (adminKey, status) => {
    const qs = new URLSearchParams();
    if (status) qs.append("status", status);
    return api.get(`/admin/copyright/complaints?${qs.toString()}`, { headers: { "X-ADMIN-KEY": adminKey } });
  },
  adminUpdate: (adminKey, complaintId, authId, payload) =>
    api.put(`/admin/copyright/complaints/${complaintId}?auth_id=${authId}`, payload, { headers: { "X-ADMIN-KEY": adminKey } }),
};

// Phase 9 - Legal Pages Editor
export const legalPagesAPI = {
  adminUpdate: (adminKey, slug, content) =>
    api.put(`/admin/legal/${slug}`, { content }, { headers: { "X-ADMIN-KEY": adminKey } }),
};

export default api;

export const workspaceAPI = {
  list: (providerUserId) => api.get(`/providers/${providerUserId}/workspace-images`),
  save: (images) => api.put("/workspace-images", { images }),
};

export const safetyAPI = {
  sos: (body) => api.post("/safety/sos", body),
  checkin: (body) => api.post("/safety/checkin", body),
  booking: (id) => api.get(`/safety/booking/${id}`),
  getContact: () => api.get("/safety/emergency-contact"),
  saveContact: (body) => api.put("/safety/emergency-contact", body),
};

export const adminSafetyAPI = {
  list: (adminKey, status = "open") => api.get("/admin/safety-alerts", { params: { status }, headers: { "X-ADMIN-KEY": adminKey } }),
  resolve: (adminKey, id, note) => api.post(`/admin/safety-alerts/${id}/resolve`, { note }, { headers: { "X-ADMIN-KEY": adminKey } }),
};

export const aiAPI = {
  describeService: (body) => api.post("/ai/describe-service", body),
  search: (query) => api.post("/ai/search", { query }),
  support: (messages) => api.post("/ai/support", { messages }),
};

export const growthAPI = {
  me: () => api.get("/provider/growth/me"),
  publicFor: (userId) => api.get(`/providers/${userId}/growth`),
};

export const countriesAPI = {
  list: () => api.get("/countries"),
  mine: () => api.get("/users/me/country"),
  setMine: (country_code) => api.put("/users/me/country", { country_code }),
  adminList: (adminKey) => api.get("/admin/countries", { headers: { "X-ADMIN-KEY": adminKey } }),
  adminUpdate: (adminKey, code, body) => api.put(`/admin/countries/${code}`, body, { headers: { "X-ADMIN-KEY": adminKey } }),
};

export const payoutAPI = {
  banks: () => api.get("/payout/banks"),
  resolve: (bank_code, account_number) => api.post("/payout/resolve", { bank_code, account_number }),
  getAccount: () => api.get("/payout/account"),
  saveAccount: (bank_code, account_number) => api.put("/payout/account", { bank_code, account_number }),
};

export const presenceAPI = {
  heartbeat: (state) => api.post("/presence/heartbeat", { state }),
  sendTyping: (to) => api.post("/presence/typing", { to }),
  isTyping: (fromId) => api.get(`/presence/typing?from_id=${encodeURIComponent(fromId)}`),
  getSettings: () => api.get("/presence/settings"),
  setSettings: (show_status) => api.put("/presence/settings", { show_status }),
  lookup: (ids) => api.get(`/presence?ids=${ids.map(encodeURIComponent).join(",")}`),
};

export const sessionAPI = {
  checkIn: (bookingId) => api.post(`/bookings/${bookingId}/check-in`),
  start: (bookingId) => api.post(`/bookings/${bookingId}/start-session`),
  queue: (bookingId) => api.get(`/bookings/${bookingId}/queue`),
  providerQueue: (date) => api.get("/provider/queue", { params: date ? { date } : {} }),
};

export const profileExtrasAPI = {
  forProvider: (authId) => api.get(`/providers/${encodeURIComponent(authId)}/extras`),
  getPrefs: () => api.get("/provider/prefs"),
  setPrefs: (body) => api.put("/provider/prefs", body),
  addPhoto: (url, caption) => api.post("/provider/work-photos", { url, caption }),
  deletePhoto: (id) => api.delete(`/provider/work-photos/${id}`),
  returnPolicy: (authId) => api.get(`/providers/${encodeURIComponent(authId)}/return-policy`),
  myReturnPolicy: () => api.get("/me/return-policy"),
  setReturnPolicy: (body) => api.put("/me/return-policy", body),
};

export const adminBackgroundsAPI = {
  list: (k) => api.get(`/admin/backgrounds`, adminHeaders(k)),
  create: (k, body) => api.post(`/admin/backgrounds`, body, adminHeaders(k)),
  update: (k, id, body) => api.patch(`/admin/backgrounds/${id}`, body, adminHeaders(k)),
  remove: (k, id) => api.delete(`/admin/backgrounds/${id}`, adminHeaders(k)),
  reorder: (k, placement, ids) => api.post(`/admin/backgrounds/reorder`, { placement, ids }, adminHeaders(k)),
  upload: (k, data, mime) => api.post(`/admin/backgrounds/upload`, { data, mime }, adminHeaders(k)),
};

export const dashboardPrefsAPI = {
  get: () => api.get(`/me/dashboard-prefs?platform=web`),
  save: (body) => api.put(`/me/dashboard-prefs`, { ...body, platform: "web" }),
};

export const bundlesAPI = {
  forProvider: (providerId) => api.get(`/providers/${providerId}/bundles`),
  mine: () => api.get(`/me/bundles`),
  create: (body) => api.post(`/me/bundles`, body),
  update: (id, body) => api.put(`/me/bundles/${id}`, body),
  remove: (id) => api.delete(`/me/bundles/${id}`),
};

export const travelRatesAPI = {
  forProvider: (providerUserId) => api.get(`/providers/${providerUserId}/travel-rates`),
  mine: () => api.get(`/travel-rates/mine`),
  create: (body) => api.post(`/travel-rates`, body),
  remove: (id) => api.delete(`/travel-rates/${id}`),
};

export const shopBundlesAPI = {
  list: (sellerAuthId) => api.get(`/shop/bundles`, { params: sellerAuthId ? { seller_auth_id: sellerAuthId } : {} }),
  mine: () => api.get(`/me/shop-bundles`),
  create: (body) => api.post(`/me/shop-bundles`, body),
  update: (id, body) => api.put(`/me/shop-bundles/${id}`, body),
  remove: (id) => api.delete(`/me/shop-bundles/${id}`),
};

// Custom requests: a customer posts a job with a mood board, relevant providers apply, they chat, the customer accepts.
export const tipsAPI = {
  info: (params) => api.get("/tips/info", { params }),
  send: (body) => api.post("/tips", body),
  received: () => api.get("/tips/received"),
  sent: () => api.get("/tips/sent"),
};

export const customRequestsAPI = {
  create: (body) => api.post("/custom-requests", body),
  mine: () => api.get("/custom-requests/mine"),
  inbox: () => api.get("/custom-requests/inbox"),
  applied: () => api.get("/custom-requests/applied"),
  unreadCount: () => api.get("/custom-requests/unread-count"),
  get: (id) => api.get(`/custom-requests/${id}`),
  apply: (id, body) => api.post(`/custom-requests/${id}/apply`, body),
  withdraw: (id) => api.post(`/custom-requests/${id}/withdraw`, {}),
  accept: (id, aid) => api.post(`/custom-requests/${id}/applications/${aid}/accept`, {}),
  decline: (id, aid) => api.post(`/custom-requests/${id}/applications/${aid}/decline`, {}),
  close: (id) => api.post(`/custom-requests/${id}/close`, {}),
  extend: (id) => api.post(`/custom-requests/${id}/extend`, {}),
  bookOffer: (aid) => api.post(`/custom-requests/applications/${aid}/book`, {}),
  messages: (aid) => api.get(`/custom-requests/applications/${aid}/messages`),
  sendMessage: (aid, body) => api.post(`/custom-requests/applications/${aid}/messages`, { body }),
};
