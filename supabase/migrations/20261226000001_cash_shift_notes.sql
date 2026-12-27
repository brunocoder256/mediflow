-- Separate opening shift notes from closing/reconciliation notes.
ALTER TABLE public.cash_sessions
  ADD COLUMN IF NOT EXISTS opening_notes text,
  ADD COLUMN IF NOT EXISTS closing_notes text;

-- Existing open-session notes are opening/shift notes.
UPDATE public.cash_sessions
SET opening_notes = notes
WHERE opening_notes IS NULL
  AND notes IS NOT NULL
  AND closed_at IS NULL;

-- Existing closed-session notes were written during close in the legacy schema.
UPDATE public.cash_sessions
SET closing_notes = notes
WHERE closing_notes IS NULL
  AND notes IS NOT NULL
  AND closed_at IS NOT NULL;
