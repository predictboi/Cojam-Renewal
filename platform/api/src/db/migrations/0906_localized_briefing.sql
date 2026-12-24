-- Optional display text. Existing resolutions and their source quotes stay intact.
ALTER TABLE resolutions ADD COLUMN briefing jsonb;
