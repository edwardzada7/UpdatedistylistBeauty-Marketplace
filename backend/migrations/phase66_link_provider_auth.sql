-- Provider rows created by the web sign up had no auth_id, so photo upload, media kit and account type could not find them.
UPDATE public.stylists s
SET auth_id = u.auth_id
FROM public.users u
WHERE s.user_id = u.id AND s.auth_id IS NULL AND u.auth_id IS NOT NULL;

-- Business accounts from the web sign up were saved as individual.
UPDATE public.stylists s
SET provider_type = 'business'
FROM public.users u
WHERE s.user_id = u.id AND u.account_type = 'business' AND COALESCE(s.provider_type, 'individual') = 'individual';
