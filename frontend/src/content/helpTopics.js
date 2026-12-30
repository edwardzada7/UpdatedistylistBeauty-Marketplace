// Help Center topics for the web app (mirrors the mobile app's Help Center, with web wording).
export const HELP_TOPICS = [
  { id: "book", audience: "customer", title: "How do I book a service?", steps: [
    "Search or browse and open a provider.",
    "Choose a service, then a date and a free time. If the provider has staff, you can pick who and see their gender.",
    "For a home visit, share your address. The travel fee is shown before you pay.",
    "Confirm the booking. Your payment is taken from your wallet and held safely.",
  ] },
  { id: "wallet", audience: "customer", title: "How do my wallet and payment work?", steps: [
    "Top up your wallet from the Wallet page.",
    "When you book, the amount moves into escrow. That means we hold it, not the provider.",
    "When the session is marked completed, the money is released to the provider.",
    "If the provider cancels or declines, your money comes back to you.",
  ] },
  { id: "reschedule", audience: "customer", title: "Can I change or cancel a booking?", steps: [
    "Open the booking in Bookings. Rescheduling is free up to 30 minutes before the appointment, up to 2 changes.",
    "The other side has to accept a new time. Your payment stays safely held meanwhile.",
    "To cancel, use Cancel on the booking. The cancellation rules are shown before you confirm.",
  ] },
  { id: "group", audience: "customer", title: "How do I book for a group?", steps: [
    "From Home, open Group booking, then New group.",
    "Choose the kind of group (family, friends, colleagues and so on) and give it a name.",
    "Add each person, then pick one service, date and time for them. If a person has an iStylist account, pick it so they get an invitation.",
    "Create the group. You can pay for everyone from your wallet, or members who joined can pay their own share from their own wallet.",
    "An unpaid session can be moved to another time or removed (opt out) until it is paid.",
  ] },
  { id: "shop-order", audience: "customer", title: "How do shop orders and refunds work?", steps: [
    "Orders show their status: placed, accepted, shipped, delivered.",
    "If something is wrong, ask the seller for a refund from the order. Say why, and add photos if you can (the mobile app lets you attach them).",
    "You can ask once per order, and only within the seller's return window after delivery.",
    "Refunds are paid by the seller by hand. They mark the order Refunded with a transfer reference, or decline with a reason.",
    "If you disagree with a decline, you can ask the platform to review it once.",
  ] },
  { id: "setup", audience: "provider", title: "How do I get my profile ready?", steps: [
    "Add a profile photo, a short bio, your services and your working hours.",
    "Set your area and location so customers nearby can find you.",
    "Follow the Get started checklist on your dashboard, or open My Growth to see what is left.",
    "Verify your identity (KYC) to earn the verified tick.",
  ] },
  { id: "requests", audience: "provider", title: "How do I handle booking requests?", steps: [
    "New requests appear in Bookings under Pending. Confirm or decline them quickly.",
    "On the day, check the customer in and start the session.",
    "You can mark a session completed 15 minutes after it starts. This releases your payment.",
    "Use Mark No-Show if the customer does not turn up.",
  ] },
  { id: "payouts", audience: "provider", title: "How do I get paid?", steps: [
    "Your earnings arrive in your wallet after a session is completed, minus the 7% iStylist commission.",
    "Open Withdraw, enter the amount and confirm.",
    "There is a ₦100 withdrawal fee. Withdrawals are paid out by hand, so they are not instant.",
  ] },
  { id: "staff", audience: "provider", title: "How do I add staff?", steps: [
    "Business accounts can open Manage Staff and add a person.",
    "Enter the name, role and gender, and add a photo and a short bio.",
    "Choose which services each staff member offers. Customers can then book a specific person.",
  ] },
  { id: "shop", audience: "provider", title: "How does my shop work?", steps: [
    "Add your own products from Shop. Official products can be listed for resale from the marketplace.",
    "Use Buy for My Shop to buy official stock outright; it stays private until you list it from Inventory.",
    "Set your return and delivery policy so buyers know what to expect.",
    "Update each order as it moves: accepted, shipped, delivered. Delivery is handled by you.",
  ] },
  { id: "shop-refund", audience: "provider", title: "What do I do when a buyer asks for a refund?", steps: [
    "Open the order. The buyer's reason and any photos are shown.",
    "If you agree, pay the buyer back yourself, then set the order to Refunded and enter the transfer reference. Refunds are manual.",
    "If you do not agree, decline with a short reason. The buyer is told and can ask the platform to review it.",
  ] },
  { id: "creator-start", audience: "creator", title: "How do I set up as a Content Creator?", steps: [
    "Open My media kit from your dashboard and add your niche, Instagram, TikTok and YouTube links, follower counts and portfolio links.",
    "Go to Services and add the packages you sell from the Content Creators category: videos, product photography, event coverage, brand promotion, video editing or monthly social content. You set your own prices.",
    "Add photos of your best work under Portfolio so clients can judge your style.",
    "Complete identity verification (KYC) from the dashboard to get the Verified badge and withdraw your earnings.",
  ] },
  { id: "creator-project", audience: "creator", title: "How does a content project work?", steps: [
    "A client books one of your packages and writes a brief: what they need, a reference link and the date they need it by.",
    "Accept the booking, then create the work.",
    "Paste links to the finished files (Google Drive, Dropbox, WeTransfer) in the project panel on the booking and submit for review.",
    "The client approves, or asks for changes. Two revisions are included.",
    "When the client approves, the payment held for the project is released to your wallet.",
  ] },
  { id: "creator-shop", audience: "creator", title: "Can I sell products as a creator?", steps: [
    "Yes. Open Shop from your dashboard to list products such as presets, props or merchandise.",
    "Orders, refunds and payouts work the same as for any other provider. The shop commission applies to each sale.",
  ] },
  { id: "events", audience: "customer", title: "How do I find and buy event tickets?", steps: [
    "Open Events from the menu to see upcoming beauty and lifestyle events.",
    "Tap an event to see the date, venue and ticket types, then choose how many tickets you want.",
    "Pay with your card or wallet. Your ticket appears under My Tickets and is emailed to you.",
    "Show the ticket QR code at the entrance. Report an event from its page if something looks wrong.",
  ] },
  { id: "provider-events", audience: "provider", title: "How do I use Events?", steps: [
    "Open Events from your dashboard to see what is coming up and to promote yourself at them.",
    "Check ticket sales and attendees from the Events page.",
    "Keep your profile and photos fresh so people attending events can find and book you.",
  ] },
  { id: "planner-start", audience: "event_planner", title: "How do I set up as an event planner?", steps: [
    "Open your profile and add your business name, photos of past events and your location, so clients trust you.",
    "Add your packages (for example wedding planning, decor or full-day coordination) with a starting price. Clients see them on your profile.",
    "Share your profile link and QR code from Share & Grow to bring in your own clients.",
  ] },
  { id: "planner-requests", audience: "event_planner", title: "How do I answer event requests and send quotes?", steps: [
    "Open Event requests from your dashboard. Each request shows the event type, date, venue, number of guests and budget.",
    "Chat with the client inside the request if you need more details.",
    "Send your quote: your price, the deposit percentage you want and a short note.",
    "The client accepts or declines. When they accept, the event is confirmed and appears on your dashboard.",
  ] },
  { id: "planner-custom", audience: "event_planner", title: "What is the difference between event requests and custom requests?", steps: [
    "Event requests are quote requests sent to you for an event. They are labelled EVENT REQUEST.",
    "Custom requests are one-off jobs a client posts for any provider who offers that service. They are labelled CUSTOM REQUEST. You can filter the list by either kind.",
    "To apply to a custom request, send your price. Your time slot is checked against your availability.",
    "When the client accepts you, it becomes a normal booking on the date and time they chose, with the same reschedule and cancellation rules.",
  ] },
  { id: "planner-paid", audience: "event_planner", title: "How do I get paid for an event?", steps: [
    "The client pays the deposit and then the balance into iStylist. We hold the money safely until the client releases it.",
    "After the event, when it is released, the money is added to your wallet.",
    "Withdraw from your wallet to your payout account. Keep your payout account and KYC up to date so withdrawals are not delayed.",
  ] },
  { id: "planner-onsite", audience: "event_planner", title: "What do I do on the day of the event?", steps: [
    "For on-site events, open the booking and tap I have arrived.",
    "Tap I am safe when you have settled in. If something is wrong, SOS alerts your emergency contact and the iStylist team.",
    "After the event, ask the client to mark it complete so your payment is released.",
  ] },
  { id: "tour", audience: "both", title: "What does the app tour show me?", steps: [
    "The welcome tour covers finding or setting up your profile, booking, getting paid, group bookings, shop and events.",
    "It shows once when you first sign in. Everything it mentions is also explained in these Help topics.",
    "Need a refresher? Come back to this page any time.",
  ] },
  { id: "safety", audience: "both", title: "How do I stay safe?", steps: [
    "Keep chats and payments inside iStylist so you are protected.",
    "Do not share phone numbers or bank details in chat.",
    "Use Report on a profile, event or message if something feels wrong, and set an emergency contact in Safety settings.",
  ] },
];

export const CUSTOMER_TOUR = [
  { title: "Find your stylist", body: "Search by service, area or gender. Open a provider to see photos, reviews and prices." },
  { title: "Book a time", body: "Pick a service and a free time. Some providers can come to you for a home visit." },
  { title: "Your money is safe", body: "Top up your wallet and pay. We hold the money until your session is done, then release it to the provider." },
  { title: "Book for a group", body: "Family, friends or colleagues? Use Group booking on the home page to book several people at once." },
  { title: "Events", body: "Browse upcoming beauty and lifestyle events from the Events page and buy tickets in a few taps. Your tickets live under My Tickets." },
  { title: "Need help?", body: "Open the Help Center any time from the Help link, or message your provider from Messages." },
];

export const CREATOR_TOUR = [
  { title: "Build your media kit", body: "Add your Instagram, TikTok and YouTube links, follower counts and portfolio. Clients see it on your profile before they book." },
  { title: "Sell your packages", body: "Add services from the Content Creators category: videos, photography, event coverage, brand promotion, editing or monthly content. You set the price." },
  { title: "Deliver and get approved", body: "Clients send a brief when they book. Submit links to your finished work. When the client approves, your payment is released. Two revisions are included." },
  { title: "Get paid", body: "Approved work is paid into your wallet and you can withdraw to your bank. Complete KYC first to unlock withdrawals." },
  { title: "Shop and events", body: "You can sell products in your shop. Events are a great place to be seen and to find coverage work." },
  { title: "Stay safe", body: "Keep chats and payments inside iStylist so you are protected. Use Report if anything feels wrong." },
];

export const PROVIDER_TOUR = [
  { title: "Set up your profile", body: "Add a photo, a short bio, your services and working hours. The Get started checklist shows what is left." },
  { title: "Get bookings", body: "Confirm or decline new requests quickly. Customers pick providers who reply fast." },
  { title: "Get paid", body: "After the session, mark it completed (allowed 15 minutes after it starts). Your money is released to your wallet, and you can withdraw to your bank." },
  { title: "Staff and shop", body: "Business accounts can add staff members. You can also sell products in your shop and buy stock from other providers." },
  { title: "Events", body: "See upcoming events from the Events page. They are a great place to be seen: keep your profile and photos fresh." },
  { title: "Stay safe", body: "Keep chats and payments inside iStylist so you are protected. Use Report if anything feels wrong." },
];
