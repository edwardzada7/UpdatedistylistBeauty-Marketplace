-- phase67: add Content Creator wording to Terms, Privacy and Community Guidelines.
-- Safe to re-run: each page is only changed if it does not already mention Content Creators.
-- Admin edits elsewhere in the page are kept (we only insert a section before "## Contact"/"## Report").

UPDATE legal_pages SET content = replace(content, '## Contact', $$## Content Creators
- Content Creators register as providers and choose the Content Creator type when they sign up. The provider type cannot be changed afterwards.
- A client books a creator package and sends a brief. The creator delivers the finished work as links (for example Google Drive or Dropbox) inside the booking.
- The client may approve the work or ask for revisions. Two revisions are included unless the package says otherwise. Payment held for the booking is released to the creator when the client approves.
- Unless the creator and client agree otherwise in writing, the client receives the right to use the delivered work for the purpose in the brief. The creator keeps ownership of raw files, and may show the finished work in their portfolio unless the client asks them not to.
- Creators must own or have permission to use everything they deliver (music, footage, images, brands). Clients must have permission to use any material they send in a brief.
- Creators and clients must keep communication and payment inside iStylist. Refunds and disputes on creator bookings are reviewed by hand.
- Creators may also list products in the Shop, under the same shop rules as other providers.

## Contact$$) WHERE slug = 'terms' AND content NOT ILIKE '%Content Creators%';

UPDATE legal_pages SET content = replace(content, '## Contact', $$## Content Creators
If you sign up as a Content Creator we also store the details you add to your media kit: your niche, social media links (Instagram, TikTok, YouTube), follower counts, portfolio links and work photos. These are shown on your public profile so clients can judge your work.
We also store the briefs clients send you, the links to the files you deliver, and the approval and revision history of each project. Delivered files stay on the third-party service you link to (for example Google Drive); we only store the links.
Anything you publish in your media kit is public. Do not add details you do not want clients to see. You can remove it at any time from your settings.

## Contact$$) WHERE slug = 'privacy' AND content NOT ILIKE '%Content Creator%';

UPDATE legal_pages SET content = replace(content, '## Report', $$## Content Creators
- Only deliver work you made or have the right to use.
- Do not use fake follower counts or links that are not yours.
- Do not share delivered files outside the agreed use without permission.

## Report$$) WHERE slug = 'community-guidelines' AND content NOT ILIKE '%Content Creators%';
