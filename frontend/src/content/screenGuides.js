// Short guide for each main page. First matching rule wins. `target` = CSS selectors of the real button to highlight.
const nav = (n) => [`[data-testid="nav-${n}"]`];
const s = (scene, title, text, target) => ({ scene, title, text, say: text, ...(target ? { target } : {}) });

export const SCREEN_GUIDES = [
  { match: /^\/custom-request\/new$/, name: "Request (Custom)", steps: [
    s("search", "Pick the service", "Choose a category, then the service you need."),
    s("booking", "Describe it and add photos", "Write what you want and add photos or a short video as a mood board. Add your area, budget and the date you need it."),
    s("group", "Providers reply", "We send it to providers who offer that service. Their offers appear on your request."),
  ] },
  { match: /^\/custom-requests$/, name: "Custom requests", steps: [
    s("booking", "Your requests and offers", "Customers see their requests and how many offers each has. Providers see requests for their services under Requests for you, and the offers they sent under My offers."),
    s("shield", "Keep it in iStylist", "Phone numbers, emails and links are blocked in chat so your booking and payment stay protected."),
  ] },
  { match: /^\/custom-requests\/[^/]+$/, name: "Custom request", steps: [
    s("group", "Compare offers", "Each provider sends a price and a message. Open Chat to ask questions, then Accept the ones you like. You can accept more than one."),
    s("calendar", "Pay & book", "After accepting, tap Pay & book. The deposit goes to the provider at once and the balance is held until the job is delivered. Requests expire after 14 days, tap Extend to reopen one."),
    s("booking", "For providers", "Apply with your price and sample photos, chat with the customer, then open the job from your offer once they pay. Mark it delivered when done so the balance is released."),
  ] },
  { match: /^\/event-requests$/, name: "Event requests", steps: [
    s("booking", "Event requests", "Planners see new requests here and reply with a price and deposit. Customers see their quotes and can accept or decline them."),
  ] },
  // ---- creator (content creators): these come first so they win over the general provider guides ----
  { match: /^\/(provider\/dashboard|dashboard)$/, name: "Creator dashboard", creatorOnly: true, steps: [
    s("booking", "Your projects at a glance", "See new project requests, work waiting for your delivery and your earnings."),
    s("feed", "Keep your media kit fresh", "Update your links, followers and portfolio so clients choose you."),
  ] },
  { match: /^\/provider\/services$|^\/my-services$/, name: "Packages", creatorOnly: true, steps: [
    s("services", "Your content packages", "Add videos, photography, event coverage, brand promotion, editing or monthly content, with your price for each.", nav("services")),
  ] },
  { match: /^\/provider\/bookings$/, name: "Projects", creatorOnly: true, steps: [
    s("booking", "Projects and briefs", "Read the client's brief, accept, then submit links to your finished work. You are paid when the client approves. Two revisions are included.", nav("bookings")),
    s("shield", "On location?", "For in-person jobs, open the booking and use I have arrived and I am safe. SOS is there if you need it."),
  ] },
  { match: /^\/profile$/, name: "Your creator profile", creatorOnly: true, steps: [
    s("profile", "Your creator profile", "Keep your photo, bio and location current, and add your media kit.", nav("profile")),
    s("shield", "Verify and get paid", "Complete KYC to unlock withdrawals and build trust with clients."),
  ] },
  { match: /^\/(user\/)?bookings$|^\/bookings$/, name: "My bookings", steps: [
    s("calendar", "Your bookings", "Upcoming and past bookings are listed here. Open one to see details, reschedule or cancel.", nav("bookings")),
    s("shield", "After the service", "Confirm it is done and leave a review. If something went wrong, report it and our team will help."),
  ] },
  { match: /^\/bookings\/[^/]+$/, name: "Booking details", steps: [
    s("calendar", "Your booking", "See the time, price and status. You can message the provider, reschedule or cancel here."),
    s("wallet", "Say thanks with a tip", "After a completed booking you can send an optional tip from your wallet. 100% goes to the provider. Add a note, and if the business has several staff, say who it is for."),
    s("shield", "SOS and check-in", "Around the appointment time the SOS button appears here. It alerts your emergency contact. You are also told when the provider checks in with I have arrived."),
  ] },
  { match: /^\/(user\/)?wallet$/, name: "Wallet", steps: [
    s("wallet", "Tips", "Providers see tips from happy customers under Tips received, with the note and who it is for. Tips are not charged commission."),
    s("wallet", "Earnings statement", "Providers can see each month's sales, iStylist's fee, any VAT on that fee and what they received, and download it as a CSV for their records."),
    s("wallet", "Your wallet", "See your balance and history. Top up to pay faster. Refunds and withdrawals are checked by our team, then sent to your bank."),
  ] },
  { match: /^\/(user\/)?(providers|stylists)$|^\/user\/services$|^\/services$/, name: "Find providers", steps: [
    s("search", "Find a provider", "Search or filter by service, area, price and rating.", nav("providers")),
    s("booking", "Open a profile", "Tap a provider to see services, photos and reviews, then book."),
  ] },
  { match: /^\/(user\/)?(providers|stylists)\/[^/]+$|^\/provider\/(?!(?:dashboard|bookings|services|availability|staff|shop|growth|promote|certificate|media-kit|events|workspace)(?:\/|$))[^/]+$/, name: "Provider profile", steps: [
    s("profile", "About this provider", "Check their photos, reviews and verification before you book."),
    s("services", "Pick services", "Tick one or more services, or choose a package, then continue."),
    s("booking", "Choose a time and pay", "Pick a free time and pay. Your money is held safely until the service is done."),
  ] },
  { match: /^\/(user\/)?feed/, name: "Feed", steps: [
    s("feed", "Inspiration feed", "Scroll photos and videos from providers. Like, comment and open a post to book the provider."),
  ] },
  { match: /^\/(user\/)?shop$/, name: "Shop", steps: [
    s("shop", "Shop products", "Browse products and bundles. Add what you like to your cart.", nav("shop")),
    s("wallet", "Checkout", "Review your cart, enter delivery details and pay. Track your order afterwards."),
  ] },
  { match: /^\/shop\/cart$/, name: "Cart", steps: [
    s("shop", "Your cart", "Change quantities or remove items, then check out."),
  ] },
  { match: /^\/(shop|user)\/orders$/, name: "Orders", steps: [
    s("shop", "Your orders", "Open an order to see its status and delivery updates."),
  ] },
  { match: /^\/groups$|^\/groups\/new$|^\/groups\/[^/]+$/, name: "Group booking", steps: [
    s("group", "Group booking", "Plan a wedding or event. Add people and services, and each person accepts their own part."),
  ] },
  { match: /^\/profile$/, name: "Your business profile", providerOnly: true, steps: [
    s("profile", "Your business profile", "Keep your photo, business name, bio and location up to date. Set your home service range and travel fees here.", nav("profile")),
    s("shield", "Verify and stay safe", "Verify your ID so clients trust you, and manage your payout and account options."),
  ] },
  { match: /^\/profile$/, name: "Your profile", steps: [
    s("profile", "Your profile", "Edit your details and photo, set your location and manage your account.", nav("profile")),
    s("shield", "Safety and help", "Find the help centre, privacy and account options here."),
  ] },
  { match: /^\/notifications$/, name: "Notifications", steps: [
    s("shield", "Your updates", "Booking changes, payments and messages show up here. Open one to act on it."),
  ] },
  // ---- provider ----
  { match: /^\/provider\/bookings$/, name: "Bookings", providerOnly: true, steps: [
    s("booking", "Handle bookings", "Accept new requests, serve your client, then mark the booking complete so you get paid.", nav("bookings")),
  ] },
  { match: /^\/provider\/services$|^\/my-services$/, name: "Services", providerOnly: true, steps: [
    s("services", "Your services", "List each service with a price and how long it takes. Bundle services into packages to sell more.", nav("services")),
  ] },
  { match: /^\/provider\/availability$/, name: "Hours", providerOnly: true, steps: [
    s("clock", "Set your hours", "Choose the days and times you work. Customers can only book times you are free."),
  ] },
  { match: /^\/provider\/staff$/, name: "Staff", providerOnly: true, steps: [
    s("profile", "Your team", "Add staff so clients can book a specific person."),
  ] },
  { match: /^\/provider\/shop/, name: "Your shop", providerOnly: true, steps: [
    s("shop", "Sell products", "Add products with clear photos and prices. Bundles sell several items at one price.", nav("shop")),
  ] },
  { match: /^\/provider\/media-kit$/, name: "Media kit", providerOnly: true, steps: [
    s("feed", "Build your media kit", "Add your social links, follower counts and portfolio. Clients see it on your profile before they book."),
  ] },
  { match: /^\/provider\/workspace$/, name: "Workspace", providerOnly: true, steps: [
    s("booking", "Your workspace", "Manage your projects, clients and deliveries in one place."),
  ] },
  { match: /^\/provider\/events$/, name: "Events", providerOnly: true, steps: [
    s("feed", "Events", "Find events to be seen at and to pick up coverage work."),
  ] },
  { match: /^\/provider\/certificate$/, name: "Certificate", providerOnly: true, steps: [
    s("shield", "Your certificate", "Your iStylist certificate shows clients you are a registered provider."),
  ] },
  { match: /^\/provider\/growth$|^\/provider\/promote/, name: "Grow your business", providerOnly: true, steps: [
    s("shield", "Grow your business", "Promote your profile and use these tools to get more views and bookings."),
  ] },
  { match: /^\/profile\/kyc$/, name: "Verify your ID", steps: [
    s("shield", "Get verified", "Upload a valid ID and a clear photo. Verified providers are trusted more."),
  ] },
  { match: /^\/(provider\/dashboard|dashboard)$/, name: "Dashboard", providerOnly: true, steps: [
    s("booking", "Your business at a glance", "See new bookings, earnings and what needs your attention today."),
  ] },
];

export const guideForPath = (path, isProvider, isCreator = false) =>
  SCREEN_GUIDES.find((g) => g.match.test(path) && (!g.providerOnly || isProvider) && (!g.creatorOnly || isCreator)) || null;
