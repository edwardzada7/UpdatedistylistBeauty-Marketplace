// Shared admin sessionStorage key.
// Single source of truth — do not redefine in screens to avoid key drift.
export const ADMIN_KEY_STORAGE = "ADMIN_KEY";

// Who is signed in to admin: "owner" (admin key) or a staff role. Set at login, cleared on logout.
export const ADMIN_ROLE_STORAGE = "ADMIN_ROLE";
export const ADMIN_NAME_STORAGE = "ADMIN_NAME";
export const ROLE_LABELS = { owner: "Owner", finance: "Finance", support: "Support", verification: "Verification", content: "Content / Marketing" };
