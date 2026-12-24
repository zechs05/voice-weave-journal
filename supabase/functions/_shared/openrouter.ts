import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const DEFAULT_TRANSCRIPTION_MODEL = "qwen/qwen-audio-3.1-asr-flash";
export const DEFAULT_TEXT_MODEL = "qwen/qwen4-35b-a3b";

export function getServiceClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRoleKey) {
    throw new Error("Supabase service configuration is missing");
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getUser(req: Request) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data, error } = await client.auth.getUser(token);
  return error ? null : data.user;
}

export async function requireAdmin(req: Request) {
  const user = await getUser(req);
  if (!user) return null;
  const { data, error } = await getServiceClient()
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw new Error("Unable to verify administrator permissions");
  return data ? user : null;
}

function encryptionKey() {
  const raw = Deno.env.get("AI_SETTINGS_ENCRYPTION_KEY");
  if (!raw || raw.length < 32) throw new Error("AI_SETTINGS_ENCRYPTION_KEY must contain at least 32 characters");
  return new TextEncoder().encode(raw).slice(0, 32);
}

export async function encryptSecret(secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", encryptionKey(), "AES-GCM", false, ["encrypt"]);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(secret));
  return { ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))), iv: btoa(String.fromCharCode(...iv)) };
}

export async function decryptSecret(ciphertext: string, ivValue: string) {
  const decode = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", encryptionKey(), "AES-GCM", false, ["decrypt"]);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(ivValue) }, key, decode(ciphertext));
  return new TextDecoder().decode(decrypted);
}

export async function getOpenRouterSettings() {
  const { data, error } = await getServiceClient()
    .from("ai_provider_settings")
    .select("api_key_ciphertext,api_key_iv,transcription_model,text_model")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error("Unable to load AI provider settings");
  if (!data?.api_key_ciphertext || !data?.api_key_iv) {
    throw new Error("OpenRouter is not configured. Ask your administrator to add the API key in Settings.");
  }
  return {
    apiKey: await decryptSecret(data.api_key_ciphertext, data.api_key_iv),
    transcriptionModel: data.transcription_model || DEFAULT_TRANSCRIPTION_MODEL,
    textModel: data.text_model || DEFAULT_TEXT_MODEL,
  };
}
