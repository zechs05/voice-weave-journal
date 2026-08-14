import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type OAuthNamespace = {
  getAuthorizationDetails: (id: string) => Promise<{ data: any; error: any }>;
  approveAuthorization: (id: string) => Promise<{ data: any; error: any }>;
  denyAuthorization: (id: string) => Promise<{ data: any; error: any }>;
};

const oauth = () => (supabase.auth as unknown as { oauth: OAuthNamespace }).oauth;

const OAuthConsent = () => {
  const [params] = useSearchParams();
  const authorizationId = params.get("authorization_id") ?? "";
  const [details, setDetails] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!authorizationId) {
        setError("Missing authorization_id");
        return;
      }
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session) {
        const next = window.location.pathname + window.location.search;
        window.location.href = "/auth?next=" + encodeURIComponent(next);
        return;
      }
      const { data, error } = await oauth().getAuthorizationDetails(authorizationId);
      if (!active) return;
      if (error) {
        setError(error.message);
        return;
      }
      const immediate = data?.redirect_url ?? data?.redirect_to;
      if (immediate && !data?.client) {
        window.location.href = immediate;
        return;
      }
      setDetails(data);
    })();
    return () => {
      active = false;
    };
  }, [authorizationId]);

  const decide = async (approve: boolean) => {
    setBusy(true);
    const { data, error } = approve
      ? await oauth().approveAuthorization(authorizationId)
      : await oauth().denyAuthorization(authorizationId);
    if (error) {
      setBusy(false);
      setError(error.message);
      return;
    }
    const target = data?.redirect_url ?? data?.redirect_to;
    if (!target) {
      setBusy(false);
      setError("No redirect returned by the authorization server.");
      return;
    }
    window.location.href = target;
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center px-5 py-10 overflow-hidden">
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, hsl(198 85% 80%) 0%, hsl(200 80% 75%) 45%, hsl(205 75% 70%) 100%)",
        }}
      />
      <div className="absolute top-20 -left-10 w-72 h-72 rounded-full bg-white/35 blur-3xl" />
      <div className="absolute bottom-0 right-0 w-96 h-72 rounded-full bg-white/40 blur-3xl" />

      <main
        className="relative z-10 w-full max-w-md rounded-[32px] p-8 backdrop-blur-2xl border border-white/60"
        style={{
          background: "linear-gradient(135deg, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0.35) 100%)",
          boxShadow: "0 30px 80px -20px hsl(210 60% 35% / 0.35), inset 0 1px 0 rgba(255,255,255,0.75)",
        }}
      >
        {error ? (
          <>
            <h1 className="font-display text-2xl text-slate-800 mb-2">Authorization failed</h1>
            <p className="text-sm text-slate-600">{error}</p>
          </>
        ) : !details ? (
          <div className="flex items-center justify-center py-8">
            <div className="w-10 h-10 border-4 border-white/70 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            <h1 className="font-display text-2xl text-slate-800 mb-2">
              Connect {details.client?.name ?? "an app"} to Soul Journal
            </h1>
            <p className="text-sm text-slate-600 mb-6">
              This lets {details.client?.name ?? "the client"} read and create journal entries as you.
              You can revoke access at any time.
            </p>
            <div className="flex gap-3">
              <Button className="flex-1 rounded-2xl" disabled={busy} onClick={() => decide(true)}>
                Approve
              </Button>
              <Button
                variant="outline"
                className="flex-1 rounded-2xl bg-white/60"
                disabled={busy}
                onClick={() => decide(false)}
              >
                Deny
              </Button>
            </div>
          </>
        )}
      </main>
    </div>
  );
};

export default OAuthConsent;
