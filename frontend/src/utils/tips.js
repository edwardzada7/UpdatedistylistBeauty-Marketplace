// Per-account "seen" flags for first-use help, kept in this browser only (never blocks the page).
const key = (authId, id) => `istylist_tip_${authId}_${id}`;

export const tipSeen = (authId, id) => {
  try {
    return !authId || localStorage.getItem(key(authId, id)) === "1";
  } catch {
    return true;
  }
};

export const markTipSeen = (authId, id) => {
  try {
    if (authId) localStorage.setItem(key(authId, id), "1");
  } catch {
    /* storage unavailable: the tip may show again, which is harmless */
  }
};

// "Not now": hide for the rest of this browser session only. It comes back next time unless "Don't show again" was ticked.
export const snoozedThisSession = (authId, id) => {
  try {
    return sessionStorage.getItem(key(authId, id) + "_snooze") === "1";
  } catch {
    return false;
  }
};

export const snoozeTip = (authId, id) => {
  try {
    sessionStorage.setItem(key(authId, id) + "_snooze", "1");
  } catch {
    /* ignore */
  }
};
