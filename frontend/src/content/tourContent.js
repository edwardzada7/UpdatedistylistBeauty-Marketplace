// Guided tour: steps (title, short text, spoken text) and the drawing for each step.
// Drawings are tiny shape lists, so web (SVG) and mobile (react-native-svg) draw the same pictures.
// Colours: p = purple, k = pink, w = white, g = soft grey, y = gold, n = green, d = dark.
export const TOUR_COLORS = { p: "#7C3AED", k: "#EC4899", w: "#FFFFFF", g: "#E5E7EB", y: "#F59E0B", n: "#10B981", d: "#374151", l: "#EDE9FE" };

// Shape: {t:"rect",x,y,w,h,r,f} | {t:"circle",cx,cy,r,f} | {t:"path",d,f,s,sw}. Canvas is 200 x 140.
export const TOUR_SCENES = {
  welcome: [
    { t: "circle", cx: 100, cy: 70, r: 56, f: "l" },
    { t: "path", d: "M100 36 L108 60 L134 62 L114 78 L121 103 L100 89 L79 103 L86 78 L66 62 L92 60 Z", f: "p" },
    { t: "circle", cx: 150, cy: 34, r: 7, f: "k" },
    { t: "circle", cx: 46, cy: 100, r: 5, f: "y" },
  ],
  search: [
    { t: "rect", x: 30, y: 24, w: 140, h: 30, r: 15, f: "l" },
    { t: "circle", cx: 52, cy: 39, r: 8, f: "w", s: "p", sw: 3 },
    { t: "path", d: "M58 45 L65 52", f: "none", s: "p", sw: 3 },
    { t: "rect", x: 30, y: 66, w: 62, h: 58, r: 10, f: "g" },
    { t: "rect", x: 108, y: 66, w: 62, h: 58, r: 10, f: "g" },
    { t: "circle", cx: 61, cy: 86, r: 11, f: "k" },
    { t: "circle", cx: 139, cy: 86, r: 11, f: "p" },
    { t: "rect", x: 42, y: 104, w: 38, h: 6, r: 3, f: "d" },
    { t: "rect", x: 120, y: 104, w: 38, h: 6, r: 3, f: "d" },
  ],
  booking: [
    { t: "rect", x: 40, y: 22, w: 120, h: 100, r: 12, f: "w", s: "p", sw: 3 },
    { t: "rect", x: 40, y: 22, w: 120, h: 28, r: 12, f: "p" },
    { t: "rect", x: 62, y: 62, w: 18, h: 14, r: 3, f: "g" },
    { t: "rect", x: 91, y: 62, w: 18, h: 14, r: 3, f: "g" },
    { t: "rect", x: 120, y: 62, w: 18, h: 14, r: 3, f: "k" },
    { t: "rect", x: 62, y: 86, w: 18, h: 14, r: 3, f: "g" },
    { t: "circle", cx: 144, cy: 104, r: 18, f: "n" },
    { t: "path", d: "M135 104 L142 111 L154 97", f: "none", s: "w", sw: 4 },
  ],
  calendar: [
    { t: "rect", x: 36, y: 24, w: 128, h: 98, r: 12, f: "w", s: "p", sw: 3 },
    { t: "rect", x: 36, y: 24, w: 128, h: 24, r: 12, f: "p" },
    { t: "rect", x: 52, y: 62, w: 96, h: 14, r: 7, f: "l" },
    { t: "rect", x: 52, y: 86, w: 70, h: 14, r: 7, f: "g" },
    { t: "circle", cx: 150, cy: 100, r: 20, f: "y" },
    { t: "path", d: "M150 88 L150 101 L159 106", f: "none", s: "w", sw: 4 },
  ],
  group: [
    { t: "circle", cx: 100, cy: 48, r: 18, f: "p" },
    { t: "path", d: "M66 112 Q66 76 100 76 Q134 76 134 112 Z", f: "p" },
    { t: "circle", cx: 52, cy: 62, r: 14, f: "k" },
    { t: "path", d: "M26 112 Q26 84 52 84 Q78 84 78 112 Z", f: "k" },
    { t: "circle", cx: 148, cy: 62, r: 14, f: "y" },
    { t: "path", d: "M122 112 Q122 84 148 84 Q174 84 174 112 Z", f: "y" },
  ],
  wallet: [
    { t: "rect", x: 32, y: 36, w: 136, h: 84, r: 14, f: "p" },
    { t: "rect", x: 32, y: 52, w: 136, h: 16, r: 0, f: "d" },
    { t: "rect", x: 46, y: 86, w: 50, h: 8, r: 4, f: "l" },
    { t: "circle", cx: 150, cy: 38, r: 20, f: "y" },
    { t: "path", d: "M143 38 L157 38 M150 30 L150 46", f: "none", s: "w", sw: 4 },
  ],
  shield: [
    { t: "path", d: "M100 20 L152 38 L152 72 Q152 108 100 124 Q48 108 48 72 L48 38 Z", f: "p" },
    { t: "path", d: "M78 72 L94 88 L124 56", f: "none", s: "w", sw: 8 },
    { t: "circle", cx: 160, cy: 28, r: 8, f: "k" },
  ],
  profile: [
    { t: "circle", cx: 100, cy: 52, r: 24, f: "k" },
    { t: "path", d: "M52 122 Q52 84 100 84 Q148 84 148 122 Z", f: "p" },
    { t: "circle", cx: 134, cy: 40, r: 14, f: "n" },
    { t: "path", d: "M127 40 L132 45 L141 35", f: "none", s: "w", sw: 3 },
  ],
  services: [
    { t: "rect", x: 34, y: 24, w: 132, h: 28, r: 10, f: "l" },
    { t: "rect", x: 34, y: 60, w: 132, h: 28, r: 10, f: "l" },
    { t: "rect", x: 34, y: 96, w: 132, h: 28, r: 10, f: "l" },
    { t: "circle", cx: 52, cy: 38, r: 7, f: "k" },
    { t: "circle", cx: 52, cy: 74, r: 7, f: "p" },
    { t: "circle", cx: 52, cy: 110, r: 7, f: "y" },
    { t: "rect", x: 68, y: 34, w: 50, h: 8, r: 4, f: "d" },
    { t: "rect", x: 68, y: 70, w: 60, h: 8, r: 4, f: "d" },
    { t: "rect", x: 68, y: 106, w: 44, h: 8, r: 4, f: "d" },
    { t: "rect", x: 134, y: 32, w: 24, h: 12, r: 6, f: "n" },
  ],
  clock: [
    { t: "circle", cx: 100, cy: 70, r: 50, f: "w", s: "p", sw: 6 },
    { t: "path", d: "M100 40 L100 72 L122 84", f: "none", s: "k", sw: 6 },
    { t: "circle", cx: 100, cy: 70, r: 5, f: "p" },
    { t: "circle", cx: 160, cy: 30, r: 8, f: "y" },
  ],
  shop: [
    { t: "path", d: "M50 52 L150 52 L158 122 L42 122 Z", f: "p" },
    { t: "path", d: "M76 52 Q76 24 100 24 Q124 24 124 52", f: "none", s: "k", sw: 7 },
    { t: "circle", cx: 82, cy: 78, r: 5, f: "w" },
    { t: "circle", cx: 118, cy: 78, r: 5, f: "w" },
    { t: "circle", cx: 160, cy: 30, r: 9, f: "y" },
  ],
  feed: [
    { t: "rect", x: 46, y: 20, w: 108, h: 100, r: 12, f: "w", s: "p", sw: 3 },
    { t: "rect", x: 56, y: 30, w: 88, h: 56, r: 8, f: "l" },
    { t: "circle", cx: 80, cy: 50, r: 8, f: "y" },
    { t: "path", d: "M56 86 L90 58 L114 76 L128 64 L144 78 L144 86 Z", f: "p" },
    { t: "path", d: "M72 108 C62 100 60 94 66 92 C70 91 72 94 72 94 C72 94 74 91 78 92 C84 94 82 100 72 108 Z", f: "k" },
  ],
};

const CUSTOMER = [
  { scene: "welcome", title: "Welcome to iStylist", text: "Book beauty, lifestyle and event services from people near you. Here is a quick tour.", say: "Welcome to iStylist. Here you can book beauty, lifestyle and event services from people near you. Let us take a quick tour." },
  { scene: "search", title: "Find who you need", text: "Use the search bar or the categories on your home page. You can also ask the AI, like “barber in Lekki” or “how do I book?”.", say: "Use the search bar or the categories on your home page. You can even ask the AI, for example, barber in Lekki, or, how do I book." , target: [`[data-testid="home-ai-search"]`], route: "/user/home" },
  { scene: "wallet", title: "Say thanks with a tip", text: "After a completed booking or job, tap Say thanks with a tip. It is optional, comes from your wallet and goes 100% to the provider. Add a note to say who should get it." },
  { scene: "booking", title: "Book and pay safely", text: "Open a provider, tick one or more services (or a package), pick a date and time, then pay. Your money is held safely until the service is done.", say: "Open a provider, choose one or more services, or a package, pick a date and time, then pay. Your money is held safely until the service is done." , target: [`[data-testid="nav-providers"]`] },
  { scene: "calendar", title: "Manage your bookings", text: "My Bookings shows everything coming up. You can reschedule or cancel there. We remind you of today's bookings so you never miss one.", say: "My Bookings shows everything coming up. You can reschedule or cancel there. We also remind you about today's bookings." , target: [`[data-testid="nav-bookings"]`] },
  { scene: "group", title: "Need something specific?", text: "Tap Request (Custom) on your profile or home page. Describe the job, add photos as a mood board and send it. Providers who offer that service reply with prices. Chat with them, accept the ones you like, then tap Pay and book. Your deposit goes to the provider and the balance is held until the job is done. A request closes after 14 days unless you extend it.", say: "Need something specific? Tap Request Custom on your profile or home page. Describe the job, add photos as a mood board and send it. Providers who offer that service reply with prices. Chat with them, accept the ones you like, then tap Pay and book. Your deposit goes to the provider and the balance is held until the job is done. A request closes after 14 days unless you extend it." },
  { scene: "group", title: "Book for a group", text: "Getting ready for a wedding or an event? Group booking lets you request many people and services at once, and each person accepts their own part.", say: "Getting ready for a wedding or an event? Group booking lets you book for many people at once. Each person accepts their own part." , target: [`[data-tour="group"]`], route: "/user/home" },
  { scene: "wallet", title: "Your wallet", text: "Top up your wallet to pay faster. Refunds and withdrawals are checked by our team and sent to your bank.", say: "Top up your wallet to pay faster. Refunds and withdrawals are checked by our team, then sent to your bank." , target: [`[data-testid="nav-profile"]`] },
  { scene: "shield", title: "Stay safe: SOS", text: "Open your booking around the appointment time to find the SOS button. In an emergency it alerts the emergency contact you saved. You can change that contact there. You will also be told when your provider checks in with I have arrived.", say: "Open your booking around the appointment time to find the SOS button. In an emergency it alerts the emergency contact you saved. You can change that contact there. You will also be told when your provider checks in with I have arrived." },
  { scene: "shield", title: "Report and block", text: "Use Report on a provider, product or message if anything feels wrong, and Block to stop someone contacting you. Our team reviews every report.", say: "Use Report on a provider, product or message if anything feels wrong, and Block to stop someone contacting you. Our team reviews every report." },
  { scene: "welcome", title: "Help is one tap away", text: "Tap the round ? button on any main page. It gives you a guide for the page you are on, replays this tour, and opens step by step help.", say: "Tap the round ? button on any main page. It gives you a guide for the page you are on, replays this tour, and opens step by step help.", target: [`[data-testid="help-fab"]`] },
];

const PROVIDER = [
  { scene: "welcome", title: "Welcome, provider", text: "Let us show you how to get set up and start receiving bookings.", say: "Welcome to iStylist. Let us show you how to get set up and start receiving bookings." },
  { scene: "profile", title: "Complete your profile", text: "Add a clear photo, your business details and your location, then verify your ID. A complete, verified profile gets more bookings.", say: "Add a clear photo, your business details and your location, then verify your I D. A complete, verified profile gets more bookings." , target: [`[data-testid="nav-settings"]`] },
  { scene: "services", title: "Add your services", text: "List each service with a price and how long it takes. Bundle several services into a package at one lower price to sell more.", say: "List each service with a price and how long it takes. You can also bundle several services into a package at one lower price." , target: [`[data-testid="nav-services"]`] },
  { scene: "clock", title: "Set your hours", text: "Set the days and hours you work. Customers can only book the times you are free. Add staff if you have a team.", say: "Set the days and hours you work. Customers can only book the times you are free. You can add staff if you have a team." , target: [`[data-testid="nav-services"]`] },
  { scene: "booking", title: "Handle bookings", text: "New bookings arrive with a notification. Accept them, serve your client, then mark the booking complete so you get paid.", say: "New bookings arrive with a notification. Accept them, serve your client, then mark the booking complete so you get paid." , target: [`[data-testid="nav-bookings"]`] },
  { scene: "wallet", title: "Receive tips", text: "Customers can tip you after a completed booking or job. 100% is yours, with no commission. If you run a business with several staff, read the tip note to see who it is for and share it fairly." },
  { scene: "booking", title: "Win custom requests", text: "Customers post jobs with photos. Requests for the services you offer show under Custom requests on your dashboard. Add your payout account, apply with your price, chat, and get chosen. When the customer pays, the deposit is credited to your wallet at once and the balance is released after delivery. Keep chats inside iStylist.", say: "Win custom requests. Customers post jobs with photos. Requests for the services you offer show under Custom requests on your dashboard. Add your payout account, apply with your price, chat, and get chosen. When the customer pays, the deposit is credited to your wallet at once and the balance is released after delivery. Keep chats inside iStylist." },
  { scene: "wallet", title: "Get paid", text: "Your earnings land in your wallet. iStylist takes 7% per booking, and a withdrawal costs a flat 100 naira. Withdrawals are sent by our team to your bank.", say: "Your earnings land in your wallet. iStylist takes seven percent per booking, and a withdrawal costs a flat one hundred naira. Withdrawals are sent by our team to your bank." , target: [`[data-testid="nav-settings"]`] },
  { scene: "shield", title: "Check in and SOS", text: "For a visit, open the booking and tap I have arrived when you get there, then I am safe during the session. If we hear nothing, our safety team calls you. SOS alerts your emergency contact and the team. Save your contact there first.", say: "For a visit, open the booking and tap I have arrived when you get there, then I am safe during the session. If we hear nothing, our safety team calls you. SOS alerts your emergency contact and the team. Save your contact there first." },
  { scene: "shop", title: "Sell and show your work", text: "Open your shop to sell products and bundles, and post photos to the feed so new clients can find you. You are ready to go.", say: "Open your shop to sell products and bundles, and post photos to the feed so new clients can find you. You are ready to go. Good luck." , target: [`[data-testid="nav-shop"]`] },
  { scene: "welcome", title: "Help is one tap away", text: "Tap the round ? button on any main page. It gives you a guide for the page you are on, replays this tour, and opens step by step help.", say: "Tap the round ? button on any main page. It gives you a guide for the page you are on, replays this tour, and opens step by step help.", target: [`[data-testid="help-fab"]`] },
];

// Creators (content creators) get their own tour: media kit, packages, delivery. Same wording as the mobile app.
const CREATOR = [
  { scene: "welcome", title: "Welcome, creator", text: "Let us show you how to get set up and start receiving projects.", say: "Welcome to iStylist. Let us show you how to get set up and start receiving projects." },
  { scene: "feed", title: "Build your media kit", text: "Add your Instagram, TikTok and YouTube links, follower counts and portfolio. Clients see it on your profile before they book.", say: "Build your media kit. Add your Instagram, TikTok and YouTube links, follower counts and portfolio. Clients see it on your profile before they book." },
  { scene: "services", title: "Sell your packages", text: "Add services from the Content Creators category: videos, photography, event coverage, brand promotion, editing or monthly content. You set the price.", say: "Sell your packages. Add services from the Content Creators category: videos, photography, event coverage, brand promotion, editing or monthly content. You set the price." },
  { scene: "booking", title: "Deliver and get approved", text: "Clients send a brief when they book. Submit links to your finished work. When the client approves, your payment is released. Two revisions are included.", say: "Deliver and get approved. Clients send a brief when they book. Submit links to your finished work. When the client approves, your payment is released. Two revisions are included." },
  { scene: "wallet", title: "Get paid", text: "Approved work is paid into your wallet and you can withdraw to your bank. Complete KYC first to unlock withdrawals.", say: "Get paid. Approved work is paid into your wallet and you can withdraw to your bank. Complete KYC first to unlock withdrawals." },
  { scene: "shield", title: "Check in and SOS", text: "For in-person work such as event coverage, open the booking and tap I have arrived, then I am safe. If we hear nothing, our safety team calls you. SOS alerts your emergency contact and the team. Keep chats and payments inside iStylist.", say: "For in-person work such as event coverage, open the booking and tap I have arrived, then I am safe. If we hear nothing, our safety team calls you. SOS alerts your emergency contact and the team. Keep chats and payments inside iStylist." },
  { scene: "welcome", title: "Help is one tap away", text: "Tap the round ? button on any main page. It gives you a guide for the page you are on, replays this tour, and opens step by step help.", say: "Tap the round ? button on any main page. It gives you a guide for the page you are on, replays this tour, and opens step by step help.", target: [`[data-testid="help-fab"]`] },
];

// Event planners: quote requests instead of fixed appointments.
const EVENT_PLANNER = [
  { scene: "welcome", title: "Welcome, event planner", text: "Let us show you how to get set up and start winning events.", say: "Let us show you how to get set up and start winning events." },
  { scene: "profile", title: "Build your profile", text: "Add your business name, photos of past events and your location so clients trust you.", say: "Add your business name, photos of past events and your location so clients trust you." },
  { scene: "services", title: "Add your packages", text: "List packages such as wedding planning, decor or full-day coordination with starting prices. Clients see them on your profile.", say: "List packages such as wedding planning, decor or full-day coordination with starting prices. Clients see them on your profile." },
  { scene: "booking", title: "Answer quote requests", text: "Clients send the event type, date, venue, guest count and budget. Reply with your price and deposit. They accept or decline.", say: "Clients send the event type, date, venue, guest count and budget. Reply with your price and deposit. They accept or decline." },
  { scene: "calendar", title: "Track your events", text: "Your dashboard shows new requests, quotes sent, confirmed events and upcoming dates.", say: "Your dashboard shows new requests, quotes sent, confirmed events and upcoming dates." },
  { scene: "shield", title: "Check in and SOS", text: "For on-site events, open the booking and tap I have arrived, then I am safe. SOS alerts your emergency contact and the team.", say: "For on-site events, open the booking and tap I have arrived, then I am safe. SOS alerts your emergency contact and the team." },
  { scene: "welcome", title: "Help is one tap away", text: "Tap the round ? button on any main page. It gives you a guide for the page you are on, replays this tour, and opens step by step help.", say: "Tap the round ? button on any main page. It gives you a guide for the page you are on, replays this tour, and opens step by step help.", target: [`[data-testid="help-fab"]`] },
];

export const TOURS = { customer: CUSTOMER, provider: PROVIDER, creator: CREATOR, event_planner: EVENT_PLANNER };

/** Which tour a provider account gets. */
export const providerTourRole = (providerData) => (providerData?.provider_type === "creator" ? "creator" : providerData?.provider_type === "event_planner" ? "event_planner" : "provider");
