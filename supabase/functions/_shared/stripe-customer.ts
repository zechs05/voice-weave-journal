import type Stripe from "https://esm.sh/stripe@18.5.0";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

type CustomerOwner = {
  id: string;
  email: string | null;
  metadata: Stripe.Metadata;
};

async function persistCustomerLink(
  admin: SupabaseClient,
  userId: string,
  customerId: string,
): Promise<void> {
  const { data, error } = await admin
    .from("stripe_customer_links")
    .upsert(
      { user_id: userId, stripe_customer_id: customerId },
      { onConflict: "user_id" },
    )
    .select("stripe_customer_id")
    .single();

  if (error || data?.stripe_customer_id !== customerId) {
    throw new Error("Unable to securely link the Stripe customer to this account");
  }
}

export function assertCustomerOwner(customer: CustomerOwner, userId: string): void {
  const ownerId = customer.metadata?.supabase_user_id;
  if (ownerId && ownerId !== userId) {
    throw new Error("Stripe customer is linked to a different account");
  }
}

export function canClaimLegacyCustomer(user: { email?: string | null; email_confirmed_at?: string | null }): boolean {
  return Boolean(user.email && user.email_confirmed_at);
}

export async function resolveStripeCustomer(
  stripe: Stripe,
  admin: SupabaseClient,
  user: { id: string; email?: string | null; email_confirmed_at?: string | null },
  createIfMissing: boolean,
): Promise<Stripe.Customer | null> {
  const { data: existingLink, error: linkError } = await admin
    .from("stripe_customer_links")
    .select("stripe_customer_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (linkError) throw new Error("Unable to load the billing account link");

  if (existingLink?.stripe_customer_id) {
    const linked = await stripe.customers.retrieve(existingLink.stripe_customer_id);
    if (!("deleted" in linked) || linked.deleted !== true) {
      assertCustomerOwner(linked, user.id);
      if (linked.metadata?.supabase_user_id !== user.id) {
        const updated = await stripe.customers.update(linked.id, {
          metadata: { ...linked.metadata, supabase_user_id: user.id },
        });
        return updated;
      }
      return linked;
    }

    await admin
      .from("stripe_customer_links")
      .delete()
      .eq("user_id", user.id)
      .eq("stripe_customer_id", existingLink.stripe_customer_id);
  }

  const ownedCustomers = await stripe.customers.search({
    query: `metadata['supabase_user_id']:'${user.id}'`,
    limit: 2,
  });

  if (ownedCustomers.data.length > 1) {
    throw new Error("Multiple Stripe customers are linked to this account");
  }

  if (ownedCustomers.data.length === 1) {
    const customer = ownedCustomers.data[0];
    await persistCustomerLink(admin, user.id, customer.id);
    return customer;
  }

  // One-time migration path for customers created before stable user mapping.
  // Refuse to guess when an email matches multiple Stripe customers.
  if (canClaimLegacyCustomer(user)) {
    const legacyMatches = await stripe.customers.list({ email: user.email, limit: 2 });
    if (legacyMatches.data.length > 1) {
      throw new Error("Multiple legacy Stripe customers match this account. Billing support is required.");
    }

    if (legacyMatches.data.length === 1) {
      const legacyCustomer = legacyMatches.data[0];
      assertCustomerOwner(legacyCustomer, user.id);
      const claimedCustomer = legacyCustomer.metadata?.supabase_user_id === user.id
        ? legacyCustomer
        : await stripe.customers.update(legacyCustomer.id, {
          metadata: { ...legacyCustomer.metadata, supabase_user_id: user.id },
        });
      await persistCustomerLink(admin, user.id, claimedCustomer.id);
      return claimedCustomer;
    }
  }

  if (!createIfMissing) return null;
  if (!user.email) throw new Error("An email address is required to create a billing account");

  const customer = await stripe.customers.create(
    {
      email: user.email,
      metadata: { supabase_user_id: user.id },
    },
    { idempotencyKey: `soul-journal-customer-${user.id}` },
  );
  await persistCustomerLink(admin, user.id, customer.id);
  return customer;
}
