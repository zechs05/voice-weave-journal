-- Stable server-only ownership mapping between Supabase users and Stripe customers.
CREATE TABLE IF NOT EXISTS public.stripe_customer_links (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_customer_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stripe_customer_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stripe_customer_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.stripe_customer_links TO service_role;
