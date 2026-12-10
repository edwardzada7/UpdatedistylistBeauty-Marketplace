-- phase79: let support tickets use all five statuses shown in admin (open, pending, in_progress, resolved, closed)
ALTER TABLE support_tickets DROP CONSTRAINT IF EXISTS support_tickets_status_check;
ALTER TABLE support_tickets
  ADD CONSTRAINT support_tickets_status_check
  CHECK (status IN ('open', 'pending', 'in_progress', 'resolved', 'closed'));
