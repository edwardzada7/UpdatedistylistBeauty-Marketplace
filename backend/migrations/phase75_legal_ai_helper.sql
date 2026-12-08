-- phase75: Privacy Policy wording for the AI helper (messages are processed by OpenAI).
-- Safe to re-run: only added if the page does not already have an "## AI helper" section.
UPDATE legal_pages SET content = replace(content, '## Contact', $$## AI helper
iStylist offers an AI helper that can write service descriptions, turn a search request into filters, and answer support questions. The text you type into these features is sent to our AI provider, OpenAI, to produce a reply. Please do not type passwords, card numbers, ID numbers or other sensitive details into the AI helper. We do not sell this text. We use it only to give you the reply. Replies are automatic and can be wrong: for refunds, disputes or account problems, contact our support team.

## Contact$$) WHERE slug = 'privacy' AND content NOT ILIKE '%## AI helper%';
