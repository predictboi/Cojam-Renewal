-- Preserve existing user preferences while accepting Vietnamese.
ALTER TABLE users DROP CONSTRAINT users_language_check,
  ADD CONSTRAINT users_language_check CHECK (language IN ('en','ko','ja','vi'));
