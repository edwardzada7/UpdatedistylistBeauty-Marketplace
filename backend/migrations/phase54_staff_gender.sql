-- Staff gender so customers can choose a male or female stylist.
ALTER TABLE staff ADD COLUMN IF NOT EXISTS gender VARCHAR(20);
