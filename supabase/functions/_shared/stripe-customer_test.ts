import { assertCustomerOwner, canClaimLegacyCustomer } from "./stripe-customer.ts";

Deno.test("customer ownership rejects a different Supabase account", () => {
  let rejected = false;
  try {
    assertCustomerOwner(
      { id: "cus_test", email: null, metadata: { supabase_user_id: "user-a" } },
      "user-b",
    );
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("A customer owned by another account was accepted");
});

Deno.test("customer ownership accepts the mapped account", () => {
  assertCustomerOwner(
    { id: "cus_test", email: null, metadata: { supabase_user_id: "user-a" } },
    "user-a",
  );
});

Deno.test("legacy email matching requires a verified email", () => {
  if (canClaimLegacyCustomer({ email: "user@example.com", email_confirmed_at: null })) {
    throw new Error("Unverified email was allowed to claim a legacy Stripe customer");
  }
  if (!canClaimLegacyCustomer({ email: "user@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" })) {
    throw new Error("Verified email was not allowed to migrate a legacy Stripe customer");
  }
});
