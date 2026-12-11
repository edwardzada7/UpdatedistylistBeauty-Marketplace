// Same shop categories as the mobile app, so a product shows in the right place on both.
export const SHOP_CATEGORIES = [
  { name: "💄 Beauty", subcategories: ["Hair Care", "Hair Extensions & Wigs", "Makeup", "Skincare", "Fragrances", "Nails", "Eyelashes & Brows", "Beauty Tools", "Salon Equipment", "Barber Equipment"] },
  { name: "👗 Fashion", subcategories: ["Shoes", "Bags", "Jewellery", "Watches", "Sunglasses", "Fashion Accessories"] },
  { name: "🧖 Wellness", subcategories: ["Spa Products", "Massage Oils", "Wellness & Self-care", "Personal Care"] },
  { name: "💍 Bridal", subcategories: ["Wedding Dresses", "Bridal Accessories", "Veils", "Bridal Makeup Kits", "Groom Accessories"] },
  { name: "🎉 Events", subcategories: ["Party Decorations", "Wedding Decorations", "Event Rentals", "Photography Props", "DJ Equipment", "Event Planner Supplies"] },
  { name: "📸 Professional Supplies", subcategories: ["Photography Equipment", "Makeup Artist Kits", "Tattoo Supplies", "Cosmetology Supplies", "Hair Stylist Tools", "Barber Supplies"] },
  { name: "🎁 Gifts", subcategories: ["Gift Boxes", "Flowers", "Customized Gifts", "Luxury Hampers"] },
  { name: "🛍 Lifestyle Essentials", subcategories: ["Candles", "Diffusers", "Room Fragrances", "Lifestyle Accessories", "Travel Accessories", "Premium Water Bottles", "Vanity Organizers"] },
];

export const subcategoriesOf = (main) => (SHOP_CATEGORIES.find((c) => c.name === main) || { subcategories: [] }).subcategories;
