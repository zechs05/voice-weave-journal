import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

export type ApiRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};

export type ApiResponse = {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

const ALLOWED_ORIGINS = new Set([
  "https://weave-journal.lovable.app",
  "https://voice-weave-journal.lovable.app",
  "https://voice-weave-journal-xl.vercel.app",
  "https://voice-weave-journal.vercel.app",
]);

function isAllowedOrigin(origin: string): boolean {
  if (ALLOWED_ORIGINS.has(origin)) return true;

  // Allow this project's generated Vercel deployment URLs, but no other Vercel projects.
  return /^https:\/\/voice-weave-journal(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(origin);
}

function headerValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export function handleCors(req: ApiRequest, res: ApiResponse): boolean {
  const origin = headerValue(req.headers.origin);
  if (origin && !isAllowedOrigin(origin)) {
    res.status(403).json({ error: "Origin is not allowed to access this API." });
    return true;
  }

  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Supabase-Url, X-Supabase-Key");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  if (req.method === "OPTIONS") {
    res.status(204).json({});
    return true;
  }
  return false;
}

export function readBody<T>(body: unknown): T {
  if (typeof body === "string") return JSON.parse(body) as T;
  return (body ?? {}) as T;
}

export async function authenticate(
  req: ApiRequest
): Promise<{ user: User; supabase: SupabaseClient } | null> {
  const authorization = headerValue(req.headers.authorization);
  const token = authorization.match(/^Bearer\\s+(.+)$/i)?.[1];
  const url = headerValue(req.headers["x-supabase-url"]);
  const anonKey = headerValue(req.headers["x-supabase-key"]);

  // These are the same public Supabase project settings already used by the
  // signed-in browser client. The user's access token is still verified by
  // Supabase Auth, so no service-role key or server-side Supabase secret is needed.
  if (!token || !url || !anonKey) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "https:") return null;
  } catch {
    return null;
  }

  const supabase = createClient(parsedUrl.origin, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;

  return { user: data.user, supabase };
}

export async function authenticateAdmin(req: ApiRequest) {
  const auth = await authenticate(req);
  if (!auth) return null;
  const { data, error } = await auth.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", auth.user.id)
    .eq("role", "admin")
    .maybeSingle();

  if (error || !data) return null;
  return auth;
}

export function methodNotAllowed(res: ApiResponse, allowed: string[]) {
  res.setHeader("Allow", allowed.join(", "));
  return res.status(405).json({ error: "Method not allowed" });
}
