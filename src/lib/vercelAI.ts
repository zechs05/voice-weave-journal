import { supabase } from "@/integrations/supabase/client";

export async function callVercelAI<T>(
  endpoint: "ai-settings" | "transcribe-audio" | "enhance-text",
  options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session?.access_token) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  const response = await fetch(`/api/${endpoint}`, {
    method: options.method || "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    credentials: "same-origin",
  });

  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) {
    throw new Error(result.error || `AI request failed (${response.status}).`);
  }
  if (result && typeof result === "object" && "error" in result && result.error) {
    throw new Error(result.error);
  }
  return result;
}
