// Lets any page start the full tour (always on the home page) or open the guide for the current page.
const listeners = new Set();
export const startTour = (role) => listeners.forEach((l) => l({ kind: "tour", role }));
export const openGuide = () => listeners.forEach((l) => l({ kind: "guide" }));
export const onTourEvent = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
