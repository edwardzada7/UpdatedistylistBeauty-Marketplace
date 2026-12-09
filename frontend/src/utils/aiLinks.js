/** Turns the helper's link keys (see AI_LINKS in backend/ai_routes.py) into real pages. */
export function aiLinkRoute(key, isProvider) {
  if (key.startsWith("guide:")) return `/help#${key.slice(6)}`;
  switch (key) {
    case "find": return "/providers";
    case "bookings": return isProvider ? "/provider/bookings" : "/user/bookings";
    case "messages": return isProvider ? "/provider/bookings" : "/user/bookings";
    case "wallet": return "/wallet";
    case "events": return "/events";
    case "shop": return "/shop";
    case "group_new": return "/groups/new";
    case "groups": return "/groups";
    case "profile": return "/profile";
    case "support": return "/support";
    default: return "/help";
  }
}
