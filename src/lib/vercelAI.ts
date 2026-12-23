import { supabase } from "@/integrations/supabase/client";

export const AI_MODEL_STORAGE_KEY = "voice-weave-ai-models";

const DEFAULT_VERCEL_API_URL =
  typeof window !== "undefined" && window.location.hostname.endsWith(".vercel.app")
    ? window.location.origin
    : "https://voice-weave-journal-xl.vercel.app";

const VERCEL_API_BASE_URL = (
  import.meta.env.VITE_VERCEL_API_URL || DEFAULT_VERCEL_API_URL
).replace(/\/+$/, "");

export type SelectedAIModels = {
  transcriptionModel?: string;
  textModel?: string;
};

export function getSelectedAIModels(): SelectedAIModels {
  if (typeof window === "undefined") return {};
  try {
    const stored = window.localStorage.getItem(AI_MODEL_STORAGE_KEY);
    return stored ? JSON.parse(stored) as SelectedAIModels : {};
  } catch {
    return {};
  }
}

export function saveSelectedAIModels(models: SelectedAIModels) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AI_MODEL_STORAGE_KEY, JSON.stringify(models));
  } catch {
    // Keep the current session usable when browser storage is unavailable.
  }
}

export async function callVercelAI<T>(
  endpoint: "ai-settings" | "transcribe-audio" | "enhance-text",
  options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session?.access_token) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  const selectedModels = getSelectedAIModels();
  const body = options.body && typeof options.body === "object"
    ? { ...(options.body as Record<string, unknown>) }
    : options.body;

  if (body && typeof body === "object" && endpoint === "transcribe-audio" && selectedModels.transcriptionModel) {
    (body as Record<string, unknown>).model = selectedModels.transcriptionModel;
  }
  if (body && typeof body === "object" && endpoint === "enhance-text" && selectedModels.textModel) {
    (body as Record<string, unknown>).model = selectedModels.textModel;
  }

  const response = await fetch(`${VERCEL_API_BASE_URL}/api/${endpoint}`, {
    method: options.method || "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "X-Supabase-Url": import.meta.env.VITE_SUPABASE_URL,
      "X-Supabase-Key": import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    credentials: "same-origin",
  });

  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(result.error || `AI request failed (${response.status}).`);
  if (result && typeof result === "object" && "error" in result && result.error) throw new Error(result.error);
  return result;
}
