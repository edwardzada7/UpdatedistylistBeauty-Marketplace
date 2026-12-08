-- phase73: Terms, Privacy and Community Guidelines wording for @usernames, advertising and staff access.
-- Safe to re-run: each page is only changed if it does not already contain the new section.
-- Admin edits elsewhere in the page are kept (a section is inserted before "## Contact" / "## Report").

UPDATE legal_pages SET content = replace(content, '## Contact', $$## Usernames
- You may choose an @username. It must be 3 to 20 characters (letters, numbers, dots and underscores) and be unique. It is shown publicly so people can find you, add you to groups and recognise you.
- You can change your username once every 30 days.
- Do not pick a name that impersonates another person, business or iStylist, or that is offensive or misleading. Names that suggest an official iStylist role (for example support or admin) are reserved.
- We may change, remove or reassign a username that breaks these rules or the Community Guidelines.

## Advertising and sponsored content
- iStylist may show advertisements on the landing page and on the sign-in and sign-up screens. Paid content is labelled "Sponsored".
- Sponsored content is provided by advertisers. iStylist does not guarantee or endorse the advertisers, their products or their websites. If you click an ad you leave iStylist and the advertiser's own terms and privacy practices apply.
- Advertisers are responsible for the accuracy and legality of their ads. We may refuse, pause or remove any ad at any time. To report an ad, contact support@istylist.online.

## Contact$$) WHERE slug = 'terms' AND content NOT ILIKE '%## Usernames%';

UPDATE legal_pages SET content = replace(content, '## Contact', $$## Usernames
If you choose an @username we store it, and the date you last changed it. Your username is public: it is shown on your profile and in search so people can find you. You can change it at most once every 30 days, and you can sign in with it instead of your email address.

## Advertising
We show sponsored ads on the landing page and on the sign-in and sign-up screens. We count how many times each ad is shown and clicked. These counts do not include your name, email address, IP address or any other personal detail. To avoid counting the same person many times in a short period we briefly compare a scrambled code made from basic device details; it is kept only in temporary memory and is not saved.
If you click an ad you go to the advertiser's own website, which has its own privacy practices. We do not share your personal information with advertisers.

## Staff access
A small number of iStylist staff can open the admin dashboard. Each person has a role that limits what they can see and do (for example finance, support, verification or content). Their actions in the admin dashboard are recorded in an activity log (who, what and when) to protect your account and our platform.

## Contact$$) WHERE slug = 'privacy' AND content NOT ILIKE '%## Usernames%';

UPDATE legal_pages SET content = replace(content, '## Report', $$## Usernames and advertising
- Do not choose a username that impersonates someone else, a business or iStylist staff, or that is offensive or misleading.
- Do not post or promote content that pretends to be a sponsored iStylist ad. Real paid ads are always labelled "Sponsored".

## Report$$) WHERE slug = 'community-guidelines' AND content NOT ILIKE '%## Usernames and advertising%';
