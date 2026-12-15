-- SQL 183: Sales → Dispatch "Dispatch details" (cartons, rolls, transport, vehicle no, LR) for a
-- sale order that is not billed yet. A billed order / Sale Bill keeps them in sales.b2b_details.
-- The Wholesale Size-wise A4 invoice prints the bill's details, else its order's.
ALTER TABLE public.sale_orders ADD COLUMN IF NOT EXISTS dispatch_details jsonb;

NOTIFY pgrst, 'reload schema';
