-- SQL 246 (1 Jan 2027): split a size group into 2-3 parts (Settings → Product → Size Groups → Split).
--
-- Tausif, KS FOOTWEAR: a long kids size group (7S … 13S, 1 … 5; "S means small size") shows all
-- its sizes in one long row in the Sale Order / Sale Bill qty window. The shop can now divide the
-- group into 2 or 3 parts; each part gets its own table (and rate box) in the window.
--
-- Only adds one empty column: products, barcodes, stock and bills are not touched. The app keeps
-- working before this is run (the Split window just can't save). Safe to run more than once.
-- Stored as [{"name": "Small", "sizes": ["7S","8S"]}, {"name": "", "sizes": ["1","2"]}].
-- Undo: ALTER TABLE public.size_groups DROP COLUMN parts;

ALTER TABLE public.size_groups
  ADD COLUMN IF NOT EXISTS parts jsonb;

COMMENT ON COLUMN public.size_groups.parts IS
  'Split of the group into parts for the qty windows: [{name, sizes[]}]. NULL = not split.';

NOTIFY pgrst, 'reload schema';
