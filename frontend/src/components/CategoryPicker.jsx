import { SHOP_CATEGORIES, subcategoriesOf } from "@/content/shopCategories";

// Main category and sub-category, the same lists the mobile shop uses. Products without a category are hidden
// from the shop's category tabs, so admin forms ask for one.
export default function CategoryPicker({ main, sub, onChange }) {
  const subs = subcategoriesOf(main);
  const cls = "border rounded-md h-10 px-2 w-full bg-white";
  return (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label className="text-sm font-medium" htmlFor="cat-main">Category</label>
        <select id="cat-main" className={cls} value={main || ""} onChange={(e) => onChange(e.target.value, "")}>
          <option value="">Choose a category</option>
          {SHOP_CATEGORIES.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
        </select>
      </div>
      <div>
        <label className="text-sm font-medium" htmlFor="cat-sub">Sub-category</label>
        <select id="cat-sub" className={cls} value={sub || ""} onChange={(e) => onChange(main, e.target.value)} disabled={!subs.length}>
          <option value="">{subs.length ? "Choose one" : "Pick a category first"}</option>
          {subs.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
    </div>
  );
}
