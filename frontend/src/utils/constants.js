import { currencySymbol } from "./money";
// API Configuration
export const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API_BASE = `${BACKEND_URL}/api`;

// App Branding
export const APP_NAME = "iStylist";
export const APP_TAGLINE = "Book Beauty, Lifestyle & Event Services";

// Currency
export const CURRENCY = currencySymbol();
export const CURRENCY_NAME = "NGN";

// Wallet
export const MIN_TOPUP_AMOUNT = 500;
export const QUICK_TOPUP_AMOUNTS = [1000, 5000, 10000, 20000];

// Stylist Filters
export const FILTER_OPTIONS = {
  ALL: "all",
  VERIFIED: "verified",
  PREMIUM: "premium",
};

export const SORT_OPTIONS = {
  RECOMMENDED: "premium",
  PRICE_LOW: "price-low",
  PRICE_HIGH: "price-high",
  HOURLY_RATE: "hourly_rate",
};

// User Roles
export const USER_ROLES = {
  USER: "user",
  PROVIDER: "provider",
  CUSTOMER: "customer",
  STYLIST: "stylist",
};

// Service Modes
export const SERVICE_MODES = {
  IN_STORE: "in_store",
  HOME_SERVICE: "home_service",
  TRAVEL_SERVICE: "travel_service",
};

// ==================== COMPREHENSIVE SERVICE CATALOG ====================

export const SERVICE_CATALOG = {
  "beauty-grooming": {
    id: "beauty-grooming",
    name: "Beauty & Grooming",
    icon: "✨",
    color: "from-pink-500 to-rose-500",
    services: {
      "barbers": {
        id: "barbers",
        name: "Barbers",
        icon: "✂️",
        subServices: [
          { id: "haircut", name: "Haircut", defaultDuration: 30, defaultPrice: 2000 },
          { id: "beard-trim", name: "Beard Trim", defaultDuration: 15, defaultPrice: 1000 },
          { id: "hair-shave", name: "Hair Shave", defaultDuration: 20, defaultPrice: 1500 },
          { id: "line-up-shape-up", name: "Line Up / Shape Up", defaultDuration: 15, defaultPrice: 1000 },
          { id: "hair-coloring-highlights", name: "Hair Coloring / Highlights", defaultDuration: 60, defaultPrice: 5000 },
          { id: "kids-haircut", name: "Kids' Haircut", defaultDuration: 20, defaultPrice: 1500 },
        ]
      },
      "hair-braiders": {
        id: "hair-braiders",
        name: "Hair Braiders",
        icon: "🧵",
        subServices: [
          { id: "box-braids", name: "Box Braids", defaultDuration: 240, defaultPrice: 15000 },
          { id: "cornrows", name: "Cornrows", defaultDuration: 120, defaultPrice: 8000 },
          { id: "twists", name: "Twists", defaultDuration: 180, defaultPrice: 12000 },
          { id: "senegalese-twists", name: "Senegalese Twists", defaultDuration: 240, defaultPrice: 15000 },
          { id: "feed-in-braids", name: "Feed-in Braids", defaultDuration: 180, defaultPrice: 12000 },
          { id: "knotless-braids", name: "Knotless Braids", defaultDuration: 300, defaultPrice: 20000 },
        ]
      },
      "dreadlocks": {
        id: "dreadlocks",
        name: "Dreadlocks",
        icon: "🔒",
        subServices: [
          { id: "dreadlock-installation", name: "Dreadlock Installation", defaultDuration: 300, defaultPrice: 25000 },
          { id: "dreadlock-maintenance", name: "Dreadlock Maintenance / Retwist", defaultDuration: 120, defaultPrice: 8000 },
          { id: "dreadlock-removal", name: "Dreadlock Removal", defaultDuration: 180, defaultPrice: 15000 },
        ]
      },
      "hairdressers": {
        id: "hairdressers",
        name: "Hairdressers",
        icon: "💇",
        subServices: [
          { id: "hair-styling", name: "Hair Styling", defaultDuration: 60, defaultPrice: 5000 },
          { id: "hair-coloring", name: "Hair Coloring / Highlights", defaultDuration: 90, defaultPrice: 8000 },
          { id: "blowouts", name: "Blowouts", defaultDuration: 45, defaultPrice: 4000 },
          { id: "hair-treatment", name: "Hair Treatment / Deep Conditioning", defaultDuration: 60, defaultPrice: 6000 },
        ]
      },
      "wig-specialists": {
        id: "wig-specialists",
        name: "Wig Specialists",
        icon: "👩",
        subServices: [
          { id: "wig-installation", name: "Wig Installation", defaultDuration: 60, defaultPrice: 10000 },
          { id: "wig-styling", name: "Wig Styling / Cutting", defaultDuration: 45, defaultPrice: 5000 },
          { id: "wig-maintenance", name: "Wig Maintenance / Cleaning", defaultDuration: 60, defaultPrice: 4000 },
        ]
      },
      "makeup-artists": {
        id: "makeup-artists",
        name: "Makeup Artists",
        icon: "💄",
        subServices: [
          { id: "bridal-makeup", name: "Bridal Makeup", defaultDuration: 120, defaultPrice: 30000 },
          { id: "party-event-makeup", name: "Party / Event Makeup", defaultDuration: 60, defaultPrice: 15000 },
          { id: "photoshoot-makeup", name: "Photoshoot Makeup", defaultDuration: 90, defaultPrice: 20000 },
          { id: "natural-everyday-makeup", name: "Natural / Everyday Makeup", defaultDuration: 45, defaultPrice: 8000 },
        ]
      },
      "gele-tech": {
        id: "gele-tech",
        name: "Gele Tech",
        icon: "🧣",
        subServices: [
          { id: "gele-tying", name: "Gele Tying", defaultDuration: 30, defaultPrice: 5000 },
          { id: "gele-event-styling", name: "Gele Styling for Events", defaultDuration: 45, defaultPrice: 8000 },
          { id: "gele-group-aso-ebi", name: "Group Gele Tying (Aso-Ebi)", defaultDuration: 120, defaultPrice: 25000 },
          { id: "gele-touch-up", name: "Gele Re-fix / Touch-up", defaultDuration: 20, defaultPrice: 3000 },
        ],
      },
      "nail-technicians": {
        id: "nail-technicians",
        name: "Nail Technicians",
        icon: "💅",
        subServices: [
          { id: "manicure", name: "Manicure", defaultDuration: 45, defaultPrice: 3000 },
          { id: "pedicure", name: "Pedicure", defaultDuration: 60, defaultPrice: 4000 },
          { id: "gel-nails", name: "Gel Nails", defaultDuration: 75, defaultPrice: 8000 },
          { id: "acrylic-nails", name: "Acrylic Nails", defaultDuration: 90, defaultPrice: 12000 },
          { id: "nail-art", name: "Nail Art", defaultDuration: 30, defaultPrice: 2000 },
        ]
      },
      "eyelash-technicians": {
        id: "eyelash-technicians",
        name: "Eyelash Technicians",
        icon: "👁️",
        subServices: [
          { id: "lash-extensions", name: "Lash Extensions", defaultDuration: 90, defaultPrice: 15000 },
          { id: "lash-lifts", name: "Lash Lifts", defaultDuration: 60, defaultPrice: 8000 },
          { id: "brow-lamination", name: "Brow Lamination", defaultDuration: 45, defaultPrice: 6000 },
          { id: "microblading", name: "Microblading", defaultDuration: 120, defaultPrice: 50000 },
          { id: "microshading", name: "Microshading", defaultDuration: 120, defaultPrice: 45000 },
          { id: "lip-blush", name: "Lip Blush", defaultDuration: 120, defaultPrice: 45000 },
          { id: "brow-tinting", name: "Brow Tinting", defaultDuration: 30, defaultPrice: 3000 },
        ]
      },
      "waxing": {
        id: "waxing",
        name: "Waxing Specialists",
        icon: "🌼",
        subServices: [
          { id: "body-wax", name: "Body Wax", defaultDuration: 45, defaultPrice: 6000 },
          { id: "brazilian-wax", name: "Brazilian Wax", defaultDuration: 45, defaultPrice: 8000 },
          { id: "leg-wax", name: "Leg Wax", defaultDuration: 30, defaultPrice: 4000 },
          { id: "underarm-wax", name: "Underarm Wax", defaultDuration: 15, defaultPrice: 2000 },
          { id: "facial-wax", name: "Facial Wax (Brows / Lip / Chin)", defaultDuration: 20, defaultPrice: 2500 },
        ]
      },
      "henna-artists": {
        id: "henna-artists",
        name: "Henna Artists",
        icon: "🌿",
        subServices: [
          { id: "bridal-henna", name: "Bridal Henna", defaultDuration: 180, defaultPrice: 30000 },
          { id: "event-henna", name: "Party / Event Henna", defaultDuration: 60, defaultPrice: 10000 },
          { id: "hands-feet-henna", name: "Hands & Feet Henna", defaultDuration: 60, defaultPrice: 8000 },
          { id: "simple-henna", name: "Simple / Minimal Henna", defaultDuration: 30, defaultPrice: 4000 },
          { id: "group-henna", name: "Group Henna (Events)", defaultDuration: 180, defaultPrice: 40000 },
        ]
      },
      "facials": {
        id: "facials",
        name: "Facials (Estheticians)",
        icon: "🧖",
        subServices: [
          { id: "basic-facial", name: "Basic Facial", defaultDuration: 45, defaultPrice: 5000 },
          { id: "deep-cleansing-facial", name: "Deep Cleansing Facial", defaultDuration: 60, defaultPrice: 8000 },
          { id: "anti-aging-facial", name: "Anti-Aging Facial", defaultDuration: 75, defaultPrice: 12000 },
          { id: "acne-treatment", name: "Acne Treatment", defaultDuration: 60, defaultPrice: 10000 },
        ]
      },
      "cosmetologists": {
        id: "cosmetologists",
        name: "Cosmetologists",
        icon: "🌸",
        subServices: [
          { id: "skin-treatment", name: "Skin Treatment / Care", defaultDuration: 60, defaultPrice: 8000 },
          { id: "body-treatments", name: "Body Treatments", defaultDuration: 90, defaultPrice: 15000 },
          { id: "non-surgical-beauty", name: "Non-surgical Beauty Procedures", defaultDuration: 60, defaultPrice: 20000 },
        ]
      },
    }
  },
  "body-aesthetics": {
    id: "body-aesthetics",
    name: "Body & Aesthetics",
    icon: "💎",
    color: "from-purple-500 to-indigo-500",
    notice: "Verified & Regulated Providers Only",
    services: {
      "non-surgical-body": {
        id: "non-surgical-body",
        name: "Non-Surgical Body Enhancement",
        icon: "💉",
        requiresVerification: true,
        subServices: [
          { id: "lip-fillers", name: "Lip Fillers", defaultDuration: 60, defaultPrice: 80000 },
          { id: "botox", name: "Botox / Wrinkle Treatments", defaultDuration: 45, defaultPrice: 100000 },
          { id: "skin-tightening", name: "Skin Tightening", defaultDuration: 60, defaultPrice: 50000 },
          { id: "fat-reduction", name: "Fat Reduction (Non-surgical)", defaultDuration: 90, defaultPrice: 150000 },
        ]
      },
      "laser-skin-devices": {
        id: "laser-skin-devices",
        name: "Laser & Skin Devices (Verified Only)",
        icon: "🔆",
        requiresVerification: true,
        subServices: [
          { id: "laser-hair-removal", name: "Laser Hair Removal", defaultDuration: 45, defaultPrice: 25000 },
          { id: "laser-skin-treatment", name: "Laser Skin Treatment", defaultDuration: 60, defaultPrice: 35000 },
          { id: "high-frequency-laser", name: "High Frequency / Laser Treatment", defaultDuration: 45, defaultPrice: 20000 },
          { id: "laser-tattoo-removal", name: "Laser Tattoo Removal", defaultDuration: 45, defaultPrice: 30000 },
        ]
      },
      "tattoo-artists": {
        id: "tattoo-artists",
        name: "Tattoo Artists",
        icon: "🎨",
        subServices: [
          { id: "small-tattoos", name: "Small / Minimalist Tattoos", defaultDuration: 60, defaultPrice: 15000 },
          { id: "large-tattoos", name: "Large / Full Body Tattoos", defaultDuration: 300, defaultPrice: 100000 },
          { id: "custom-designs", name: "Custom Designs", defaultDuration: 180, defaultPrice: 50000 },
          { id: "portrait-tattoos", name: "Portrait Tattoos", defaultDuration: 240, defaultPrice: 80000 },
          { id: "coverup-tattoos", name: "Cover-up Tattoos", defaultDuration: 180, defaultPrice: 60000 },
          { id: "black-grey-tattoos", name: "Black & Grey Tattoos", defaultDuration: 120, defaultPrice: 40000 },
          { id: "color-tattoos", name: "Color Tattoos", defaultDuration: 150, defaultPrice: 50000 },
          { id: "tattoo-touchups", name: "Tattoo Touch ups", defaultDuration: 60, defaultPrice: 20000 },
          { id: "tattoo-removal", name: "Tattoo Removal", defaultDuration: 60, defaultPrice: 30000 },
        ]
      },
      "body-piercing": {
        id: "body-piercing",
        name: "Body Piercing",
        icon: "💎",
        subServices: [
          { id: "ear-piercing", name: "Ear Piercing", defaultDuration: 15, defaultPrice: 3000 },
          { id: "nose-piercing", name: "Nose Piercing", defaultDuration: 15, defaultPrice: 5000 },
          { id: "body-piercing-general", name: "Body Piercing", defaultDuration: 30, defaultPrice: 8000 },
        ]
      },
      "medical-surgical": {
        id: "medical-surgical",
        name: "Medical / Surgical (Verified Only)",
        icon: "🏥",
        requiresVerification: true,
        subServices: [
          { id: "teeth-whitening", name: "Teeth Whitening", defaultDuration: 60, defaultPrice: 50000 },
          { id: "hair-transplant", name: "Hair Transplant", defaultDuration: 480, defaultPrice: 500000 },
          { id: "cosmetic-surgery", name: "Cosmetic Surgery", defaultDuration: 240, defaultPrice: 1000000 },
        ]
      },
    }
  },
  "wellness-care": {
    id: "wellness-care",
    name: "Wellness & Care",
    icon: "🧘",
    color: "from-green-500 to-teal-500",
    services: {
      "spa-services": {
        id: "spa-services",
        name: "Spa Services",
        icon: "🧖‍♀️",
        subServices: [
          { id: "full-body-massage", name: "Full Body Massage", defaultDuration: 90, defaultPrice: 15000 },
          { id: "head-neck-massage", name: "Head & Neck Massage", defaultDuration: 30, defaultPrice: 5000 },
          { id: "aromatherapy", name: "Aromatherapy", defaultDuration: 60, defaultPrice: 12000 },
          { id: "massage-therapy", name: "Massage Therapy", defaultDuration: 60, defaultPrice: 10000 },
          { id: "deep-tissue-massage", name: "Deep Tissue Massage", defaultDuration: 75, defaultPrice: 18000 },
          { id: "sports-massage", name: "Sports Massage", defaultDuration: 60, defaultPrice: 15000 },
          { id: "reflexology", name: "Reflexology", defaultDuration: 45, defaultPrice: 8000 },
        ]
      },
      "body-therapy": {
        id: "body-therapy",
        name: "Body Therapy",
        icon: "🌿",
        subServices: [
          { id: "body-scrubs", name: "Body Scrubs / Exfoliation", defaultDuration: 60, defaultPrice: 10000 },
          { id: "body-wraps", name: "Body Wraps", defaultDuration: 75, defaultPrice: 15000 },
        ]
      },
      "wellness-treatments": {
        id: "wellness-treatments",
        name: "Wellness Treatments",
        icon: "🍃",
        subServices: [
          { id: "yoga", name: "Yoga", defaultDuration: 60, defaultPrice: 5000 },
          { id: "meditation", name: "Meditation", defaultDuration: 45, defaultPrice: 4000 },
          { id: "fitness-coaching", name: "Fitness Coaching", defaultDuration: 60, defaultPrice: 8000 },
        ]
      },
    }
  },
  "fashion-bridal": {
    id: "fashion-bridal",
    name: "Fashion & Bridal",
    icon: "👗",
    color: "from-amber-500 to-orange-500",
    services: {
      "fashion-designers": {
        id: "fashion-designers",
        name: "Fashion Designers",
        icon: "🎨",
        subServices: [
          { id: "custom-clothing", name: "Custom Clothing Design", defaultDuration: 120, defaultPrice: 50000 },
          { id: "outfit-styling", name: "Outfit Styling", defaultDuration: 90, defaultPrice: 20000 },
          { id: "fittings-alterations", name: "Fittings & Alterations", defaultDuration: 60, defaultPrice: 10000 },
        ]
      },
      "bridal-designers": {
        id: "bridal-designers",
        name: "Bridal Designers",
        icon: "👰",
        subServices: [
          { id: "wedding-dress", name: "Wedding Dress Design", defaultDuration: 180, defaultPrice: 150000 },
          { id: "bridal-accessories", name: "Bridal Accessories", defaultDuration: 60, defaultPrice: 30000 },
          { id: "bridal-fittings", name: "Fittings & Alterations", defaultDuration: 90, defaultPrice: 20000 },
        ]
      },
      "wardrobe-stylists": {
        id: "wardrobe-stylists",
        name: "Wardrobe Stylists",
        icon: "👗",
        subServices: [
          { id: "wardrobe-personal-styling", name: "Personal Styling Session", defaultDuration: 60, defaultPrice: 25000 },
          { id: "wardrobe-event-styling", name: "Event / Occasion Styling", defaultDuration: 90, defaultPrice: 35000 },
          { id: "wardrobe-photoshoot-styling", name: "Photoshoot / Editorial Styling", defaultDuration: 180, defaultPrice: 60000 },
          { id: "wardrobe-closet-audit", name: "Closet Audit & Organising", defaultDuration: 120, defaultPrice: 40000 },
          { id: "wardrobe-shopping-assist", name: "Personal Shopping Assistance", defaultDuration: 180, defaultPrice: 30000 },
        ],
      },
      "models": {
        id: "models",
        name: "Models",
        icon: "🚶",
        subServices: [
          { id: "runway-modeling", name: "Runway Modeling", defaultDuration: 120, defaultPrice: 50000 },
          { id: "photoshoot-modeling", name: "Photoshoot Modeling", defaultDuration: 180, defaultPrice: 40000 },
          { id: "promotional-events", name: "Promotional Events", defaultDuration: 240, defaultPrice: 30000 },
        ]
      },
    }
  },
  "events-entertainment": {
    id: "events-entertainment",
    name: "Events & Entertainment",
    icon: "🎉",
    color: "from-blue-500 to-cyan-500",
    services: {
      "event-planners": {
        id: "event-planners",
        name: "Event Planners",
        icon: "📋",
        subServices: [
          { id: "weddings", name: "Weddings", defaultDuration: 480, defaultPrice: 200000 },
          { id: "traditional-weddings", name: "Traditional Weddings (Engagement & Introduction)", defaultDuration: 480, defaultPrice: 180000 },
          { id: "white-weddings", name: "White / Church Weddings", defaultDuration: 480, defaultPrice: 250000 },
          { id: "court-weddings", name: "Court / Civil Weddings", defaultDuration: 180, defaultPrice: 80000 },
          { id: "destination-weddings", name: "Destination Weddings", defaultDuration: 720, defaultPrice: 500000 },
          { id: "wedding-day-coordination", name: "Wedding Day Coordination", defaultDuration: 600, defaultPrice: 120000 },
          { id: "birthday-parties", name: "Birthday Parties", defaultDuration: 240, defaultPrice: 50000 },
          { id: "corporate-events", name: "Corporate Events", defaultDuration: 360, defaultPrice: 150000 },
          { id: "baby-showers", name: "Baby Showers & Naming Ceremonies", defaultDuration: 180, defaultPrice: 60000 },
          { id: "burial-memorial", name: "Burial & Memorial Services", defaultDuration: 480, defaultPrice: 150000 },
          { id: "anniversaries", name: "Anniversaries", defaultDuration: 240, defaultPrice: 80000 },
          { id: "graduation-parties", name: "Graduation Parties", defaultDuration: 240, defaultPrice: 60000 },
          { id: "launches-popups", name: "Product Launches & Pop-ups", defaultDuration: 300, defaultPrice: 120000 },
          { id: "full-coordination", name: "Full Event Coordination", defaultDuration: 480, defaultPrice: 250000 },
          { id: "day-of-coordination", name: "Day-of Coordination", defaultDuration: 480, defaultPrice: 100000 },
          { id: "venue-sourcing", name: "Venue Sourcing", defaultDuration: 120, defaultPrice: 30000 },
        ]
      },
      "event-decor": {
        id: "event-decor",
        name: "Event Decor & Styling",
        icon: "🎈",
        subServices: [
          { id: "balloon-decor", name: "Balloon Decor", defaultDuration: 180, defaultPrice: 50000 },
          { id: "stage-backdrop", name: "Stage & Backdrop Design", defaultDuration: 240, defaultPrice: 120000 },
          { id: "floral-arrangements", name: "Floral Arrangements", defaultDuration: 180, defaultPrice: 60000 },
          { id: "table-styling", name: "Table Styling & Setup", defaultDuration: 180, defaultPrice: 70000 },
        ],
      },
      "event-rentals": {
        id: "event-rentals",
        name: "Event Rentals",
        icon: "🪑",
        subServices: [
          { id: "chairs-tables", name: "Chairs & Tables", defaultDuration: 480, defaultPrice: 60000 },
          { id: "tents-canopies", name: "Tents & Canopies", defaultDuration: 480, defaultPrice: 80000 },
          { id: "sound-lighting", name: "Sound & Lighting", defaultDuration: 480, defaultPrice: 100000 },
        ],
      },
      "event-staff": {
        id: "event-staff",
        name: "Ushers & Event Staff",
        icon: "🧑‍💼",
        subServices: [
          { id: "ushers-hostesses", name: "Ushers & Hostesses", defaultDuration: 480, defaultPrice: 40000 },
          { id: "event-assistants", name: "Event Assistants", defaultDuration: 480, defaultPrice: 30000 },
        ],
      },
      "mcs": {
        id: "mcs",
        name: "MCs",
        icon: "🎤",
        subServices: [
          { id: "event-hosting", name: "Event Hosting", defaultDuration: 240, defaultPrice: 100000 },
          { id: "public-speaking", name: "Public Speaking", defaultDuration: 60, defaultPrice: 50000 },
        ]
      },
      "djs": {
        id: "djs",
        name: "DJs",
        icon: "🎧",
        subServices: [
          { id: "music-mixing", name: "Music Mixing / DJing", defaultDuration: 300, defaultPrice: 80000 },
        ]
      },
      "hype-men": {
        id: "hype-men",
        name: "Hype Men / Performers",
        icon: "📢",
        subServices: [
          { id: "live-performances", name: "Live Performances", defaultDuration: 120, defaultPrice: 50000 },
          { id: "crowd-engagement", name: "Crowd Engagement", defaultDuration: 180, defaultPrice: 40000 },
        ]
      },
      "artists": {
        id: "artists",
        name: "Artists",
        icon: "🎭",
        subServices: [
          { id: "singing-music", name: "Singing / Music Performances", defaultDuration: 120, defaultPrice: 100000 },
          { id: "acting-theater", name: "Acting / Theater", defaultDuration: 180, defaultPrice: 80000 },
        ]
      },
      "paparazzi": {
        id: "paparazzi",
        name: "Paparazzi",
        icon: "📸",
        subServices: [
          { id: "paparazzi-event-coverage", name: "Event Coverage", defaultDuration: 180, defaultPrice: 80000 },
          { id: "paparazzi-red-carpet", name: "Red Carpet / Arrival Coverage", defaultDuration: 120, defaultPrice: 60000 },
          { id: "paparazzi-candid", name: "Candid Celebrity / Influencer Shots", defaultDuration: 120, defaultPrice: 50000 },
          { id: "paparazzi-social-content", name: "Social Media Content Capture", defaultDuration: 90, defaultPrice: 30000 },
        ],
      },
      "video-vixens": {
        id: "video-vixens",
        name: "Video Vixens",
        icon: "🎬",
        subServices: [
          { id: "vixen-music-video", name: "Music Video Appearance", defaultDuration: 480, defaultPrice: 100000 },
          { id: "vixen-brand-video", name: "Promotional / Brand Video", defaultDuration: 240, defaultPrice: 80000 },
          { id: "vixen-live-show", name: "Live Show / Event Appearance", defaultDuration: 180, defaultPrice: 60000 },
        ],
      },
      "food-vendors": {
        id: "food-vendors",
        name: "Food Vendors",
        icon: "🍽️",
        subServices: [
          { id: "catering", name: "Catering", defaultDuration: 300, defaultPrice: 100000 },
          { id: "snacks-drinks", name: "Snacks & Drinks", defaultDuration: 180, defaultPrice: 30000 },
        ]
      },
      "dancers": {
        id: "dancers",
        name: "Dancers",
        icon: "💃",
        subServices: [
          { id: "dance-event-performance", name: "Event Performance", defaultDuration: 60, defaultPrice: 50000 },
          { id: "dance-choreography", name: "Choreography for an Event", defaultDuration: 120, defaultPrice: 60000 },
          { id: "dance-private-lesson", name: "Private Dance Lesson", defaultDuration: 60, defaultPrice: 15000 },
        ],
      },
    }
  },
  "content-creators": {
    id: "content-creators",
    name: "Content Creators",
    icon: "🎬",
    color: "from-fuchsia-500 to-pink-500",
    services: {
      "video-production": {
        id: "video-production",
        name: "Video Production",
        icon: "🎬",
        subServices: [
          { id: "video-1", name: "1 Video", defaultDuration: 180, defaultPrice: 50000 },
          { id: "video-3", name: "3 Videos", defaultDuration: 480, defaultPrice: 130000 },
          { id: "video-5", name: "5 Videos", defaultDuration: 720, defaultPrice: 200000 },
        ],
      },
      "product-photography": {
        id: "product-photography",
        name: "Product Photography",
        icon: "📷",
        subServices: [
          { id: "product-photos-5", name: "5 Edited Photos", defaultDuration: 120, defaultPrice: 25000 },
          { id: "product-photos-10", name: "10 Edited Photos", defaultDuration: 180, defaultPrice: 45000 },
          { id: "product-photos-20", name: "20 Edited Photos", defaultDuration: 300, defaultPrice: 80000 },
        ],
      },
      "event-coverage": {
        id: "event-coverage",
        name: "Event Coverage",
        icon: "🎥",
        subServices: [
          { id: "coverage-2h", name: "2-Hour Coverage", defaultDuration: 120, defaultPrice: 60000 },
          { id: "coverage-5h", name: "5-Hour Coverage", defaultDuration: 300, defaultPrice: 130000 },
        ],
      },
      "brand-promotion": {
        id: "brand-promotion",
        name: "Brand Promotion",
        icon: "📣",
        subServices: [
          { id: "promo-campaign", name: "One Promotional Campaign", defaultDuration: 240, defaultPrice: 100000 },
        ],
      },
      "video-editing": {
        id: "video-editing",
        name: "Video Editing",
        icon: "✂️",
        subServices: [
          { id: "edit-per-video", name: "Video Editing (per video)", defaultDuration: 180, defaultPrice: 20000 },
        ],
      },
      "social-media-content": {
        id: "social-media-content",
        name: "Social Media Content",
        icon: "📱",
        subServices: [
          { id: "monthly-content", name: "Monthly Content Package", defaultDuration: 600, defaultPrice: 150000 },
        ],
      },
    }
  },
  "classes-learning": {
    id: "classes-learning",
    name: "Classes & Learning",
    icon: "📚",
    color: "from-violet-500 to-purple-500",
    services: {
      "beauty-classes": {
        id: "beauty-classes",
        name: "Beauty Classes",
        icon: "🎓",
        subServices: [
          { id: "makeup-training", name: "Makeup Training", defaultDuration: 240, defaultPrice: 50000 },
          { id: "hair-styling-training", name: "Hair Styling Training", defaultDuration: 240, defaultPrice: 40000 },
          { id: "nail-lash-training", name: "Nail & Lash Training", defaultDuration: 180, defaultPrice: 35000 },
          { id: "tattoo-body-art-training", name: "Tattoo & Body Art Training", defaultDuration: 300, defaultPrice: 80000 },
        ]
      },
      "wellness-training": {
        id: "wellness-training",
        name: "Wellness Training",
        icon: "🧘",
        subServices: [
          { id: "massage-therapy-training", name: "Massage Therapy Training", defaultDuration: 240, defaultPrice: 60000 },
          { id: "fitness-yoga-training", name: "Fitness / Yoga Training", defaultDuration: 180, defaultPrice: 30000 },
        ]
      },
    }
  },
};

// Helper functions
export const getServiceCategories = () => {
  return Object.values(SERVICE_CATALOG).map(cat => ({
    id: cat.id,
    name: cat.name,
    icon: cat.icon,
    color: cat.color,
    notice: cat.notice,
    serviceCount: Object.keys(cat.services).length
  }));
};

export const getServicesByCategory = (categoryId) => {
  const category = SERVICE_CATALOG[categoryId];
  if (!category) return [];
  return Object.values(category.services);
};

export const getSubServices = (categoryId, serviceId) => {
  const category = SERVICE_CATALOG[categoryId];
  if (!category) return [];
  const service = category.services[serviceId];
  if (!service) return [];
  return service.subServices || [];
};

export const getAllSubServices = () => {
  const subServices = [];
  Object.values(SERVICE_CATALOG).forEach(cat => {
    Object.values(cat.services).forEach(svc => {
      (svc.subServices || []).forEach(sub => {
        subServices.push({
          ...sub,
          serviceId: svc.id,
          serviceName: svc.name,
          serviceIcon: svc.icon,
          categoryId: cat.id,
          categoryName: cat.name,
          requiresVerification: svc.requiresVerification || false
        });
      });
    });
  });
  return subServices;
};

export const findSubService = (subServiceId) => {
  for (const cat of Object.values(SERVICE_CATALOG)) {
    for (const svc of Object.values(cat.services)) {
      const found = (svc.subServices || []).find(sub => sub.id === subServiceId);
      if (found) {
        return {
          ...found,
          serviceId: svc.id,
          serviceName: svc.name,
          serviceIcon: svc.icon,
          categoryId: cat.id,
          categoryName: cat.name,
          requiresVerification: svc.requiresVerification || false
        };
      }
    }
  }
  return null;
};

// Legacy SERVICE_CATEGORIES for backward compatibility
export const SERVICE_CATEGORIES = Object.values(SERVICE_CATALOG).map(cat => ({
  id: cat.id,
  name: cat.name,
  icon: cat.icon,
  color: cat.color,
  notice: cat.notice,
  services: Object.values(cat.services).map(svc => ({
    id: svc.id,
    name: svc.name,
    icon: svc.icon,
    requiresVerification: svc.requiresVerification
  }))
}));

// Legacy STYLIST_SERVICES for backward compatibility
export const STYLIST_SERVICES = SERVICE_CATEGORIES.flatMap(cat => 
  cat.services.map(s => ({ ...s, category: cat.id }))
);

// Phase Info
export const PHASE = 1;
export const PHASE_2_FEATURES = [
  "Booking System",
  "Chat Messaging",
  "Order Management",
  "Product Marketplace",
  "Reviews & Ratings",
  "Payment Gateway",
];

// Toast Messages
export const TOAST_MESSAGES = {
  PROFILE_UPDATED: "Profile updated successfully!",
  PROFILE_UPDATE_FAILED: "Failed to update profile",
  WALLET_TOPUP_SUCCESS: "Wallet topped up successfully!",
  WALLET_TOPUP_FAILED: "Failed to top up wallet",
  BOOKING_PHASE_2: "Booking feature coming in Phase 2!",
  LOAD_FAILED: "Failed to load data. Please try again.",
  SERVICES_SAVED: "Services saved successfully!",
  SERVICES_SAVE_FAILED: "Failed to save services",
};

// Breakpoints (Tailwind)
export const BREAKPOINTS = {
  SM: 640,
  MD: 768,
  LG: 1024,
  XL: 1280,
};
