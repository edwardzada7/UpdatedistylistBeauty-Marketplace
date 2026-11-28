import api from "@/services/api";

const adminHeaders = (adminKey) => ({ headers: { "X-ADMIN-KEY": adminKey } });

export const adminShopPayoutsAPI = {
  list: async (adminKey) => (await api.get("/admin/shop-payouts", adminHeaders(adminKey))).data,
  release: async (adminKey, id, force = false) => (await api.post(`/admin/shop-payouts/${id}/release?force=${force ? "true" : "false"}`, {}, adminHeaders(adminKey))).data,
  releaseDue: async (adminKey) => (await api.post("/admin/shop-payouts/release-due", {}, adminHeaders(adminKey))).data,
};

export const sellerPayoutsAPI = {
  mine: async () => (await api.get("/shop/payouts/me")).data,
};
