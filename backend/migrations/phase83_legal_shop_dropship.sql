-- phase83: bring Terms, Privacy, Refund Policy and Community Guidelines up to date for the Shop,
-- the iStylist Store (items iStylist ships itself), guest checkout, push notifications and feedback.
-- Safe to re-run: each section is only added if it is not already there. Admin edits elsewhere are kept
-- (sections are inserted before "## Contact" / "## Chargebacks" / "## Report").
-- DRAFT WORDING: have your lawyer read it before you run it.

-- ---------------------------------------------------------------- Terms
UPDATE legal_pages SET content = replace(content, '## Contact', $$## Shop and iStylist Store
- The Shop sells products from two kinds of seller. Products from providers are sold by that provider. Products in the iStylist Store are sold by iStylist, which gets them from its own suppliers and arranges delivery to you.
- When you buy from the iStylist Store, iStylist is your seller. We hold your payment until you confirm that you received your order, or until the confirmation window ends: 3 days after delivery for local orders and 7 days for orders shipped from abroad. After that, we pay our supplier.
- The delivery time shown on each product is an estimate. If an iStylist Store order is not delivered in time, you will be refunded in full.
- You can report an order that was not delivered, or arrived wrong, damaged or faulty, in the order screen before the confirmation window ends. Include photos. We review each report and decide it fairly after hearing the supplier or provider.
- Opened beauty and personal-care items cannot be returned for change of mind.
- Refunds and seller payouts are processed by iStylist and are not instant. We pay refunds back to you, usually within a few working days.
- You can buy as a guest. We email your order link to the address you give, and you can track the order and confirm receipt with that link.
- Do not contact suppliers or sellers to buy outside iStylist. Keeping payment and delivery inside iStylist is what protects you.

## Feedback
We may ask you for feedback about iStylist, bookings, shop orders or providers (for example a rating or a short survey). Answering is optional. We may use feedback, without your name, to improve the service.

## Contact$$) WHERE slug = 'terms' AND content NOT ILIKE '%## Shop and iStylist Store%';

-- ---------------------------------------------------------------- Privacy
UPDATE legal_pages SET content = replace(content, 'Payment processors (Flutterwave)', 'Payment processors (Paystack and Flutterwave)')
WHERE slug = 'privacy' AND content LIKE '%Payment processors (Flutterwave)%';

UPDATE legal_pages SET content = replace(content, '## Contact', $$## Shop orders and delivery
When you place a Shop order we collect your delivery name, address and phone number, and your email if you buy as a guest. For products sold by a provider, we share these details with that provider so they can deliver. For products in the iStylist Store, we share them only with the supplier or courier that delivers your order, only for that delivery. Suppliers must not use your details for marketing, keep them longer than needed, or contact you outside the order. We keep order records for accounting and dispute purposes.

## Notifications
If you allow notifications, we store a device token so we can send you push notifications about bookings, orders, messages and your account. You can turn notifications off in your phone settings at any time.

## Feedback and surveys
If you answer a rating or survey, we store your answers with your account so we can improve the service. We use results in summary form. We may contact you about your feedback if you ask us to.

## Contact$$) WHERE slug = 'privacy' AND content NOT ILIKE '%## Shop orders and delivery%';

-- ---------------------------------------------------------------- Refund policy
UPDATE legal_pages SET content = replace(content, '## Chargebacks', $$## Shop Refunds
- **iStylist Store orders**: if your order is not delivered in time, you get a full refund. If it arrives wrong, damaged or faulty, report it in the order screen with photos before the confirmation window ends (3 days after delivery for local orders, 7 days for orders from abroad) and we will refund or replace it. Opened beauty and personal-care items cannot be returned for change of mind.
- **Provider products**: contact the provider first through the order. If it is not resolved, ask for a refund in the order screen and iStylist will review it.
- Shop refunds are paid back by iStylist, usually within a few working days, and are not instant.

## Chargebacks$$) WHERE slug = 'refund-policy' AND content NOT ILIKE '%## Shop Refunds%';

-- ---------------------------------------------------------------- Community guidelines
UPDATE legal_pages SET content = replace(content, '## Report', $$## Shop
- Only list products that are genuine, new where stated, and legal to sell in Nigeria, with the approvals the product needs (for example NAFDAC for cosmetics and food).
- Do not sell counterfeit, expired, banned or unsafe items, including skin-lightening products with banned ingredients.
- Describe products honestly and ship them on time. Do not ask buyers to pay or deal outside iStylist.

## Report$$) WHERE slug = 'community-guidelines' AND content NOT ILIKE '%## Shop%';
