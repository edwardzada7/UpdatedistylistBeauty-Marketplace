-- One-time, safe to re-run.
-- Accounts that were scrubbed to "Deleted user" but never flagged is_deleted kept showing in provider lists.
-- This flags them and takes what they offered off the platform. Bookings, wallets and history are kept.

UPDATE users
SET is_deleted = TRUE,
    deleted_at = COALESCE(deleted_at, NOW())
WHERE COALESCE(is_deleted, FALSE) = FALSE
  AND (lower(name) = 'deleted user' OR email LIKE '%@deleted.invalid');

DELETE FROM services
WHERE stylist_id IN (
  SELECT s.id FROM stylists s JOIN users u ON u.id = s.user_id WHERE u.is_deleted = TRUE
);

DELETE FROM provider_posts
WHERE provider_auth_id IN (SELECT auth_id FROM users WHERE is_deleted = TRUE);

-- Preview what was cleaned:
-- SELECT id, auth_id, name, email, deleted_at FROM users WHERE is_deleted = TRUE ORDER BY deleted_at DESC;
