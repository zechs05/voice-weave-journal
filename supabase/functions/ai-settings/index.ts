import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { encryptSecret, getServiceClient, requireAdmin } from "../_shared/openrouter.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

const DEFAULT_TRANSCRIPTION_MODEL = "qwen/qwen-audio-3.1-asr-flash";
const DEFAULT_TEXT_MODEL = "qwen/qwen4-35b-a3b";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = await requireAdmin(req);
  if (!admin) return new Response(JSON.stringify({ error: "Administrator access required" }), { status: 403, headers: corsHeaders });

  const db = getServiceClient();
  try {
    if (req.method === "GET") {
      const { data, error } = await db.from("ai_provider_settings").select("transcription_model,text_model,api_key_ciphertext").eq("id", 1).maybeSingle();
      if (error) throw error;
      return new Response(JSON.stringify({
        configured: Boolean(data?.api_key_ciphertext),
        transcriptionModel: data?.transcription_model || DEFAULT_TRANSCRIPTION_MODEL,
        textModel: data?.text_model || DEFAULT_TEXT_MODEL,
      }), { headers: corsHeaders });
    }

    if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: corsHeaders });
    const body = await req.json();
    const transcriptionModel = String(body.transcriptionModel || DEFAULT_TRANSCRIPTION_MODEL);
    const textModel = String(body.textModel || DEFAULT_TEXT_MODEL);
    const allowedTranscription = [DEFAULT_TRANSCRIPTION_MODEL, "openai/whisper-1", "deepgram/nova-3"];
    const allowedText = [DEFAULT_TEXT_MODEL, "deepseek/deepseek-v4.1-flash", "deepseek/deepseek-chat-v3.1"];
    if (!allowedTranscription.includes(transcriptionModel) || !allowedText.includes(textModel)) {
      return new Response(JSON.stringify({ error: "Choose a supported model from the settings list." }), { status: 400, headers: corsHeaders });
    }

    const { data: existing } = await db.from("ai_provider_settings").select("api_key_ciphertext,api_key_iv").eq("id", 1).maybeSingle();
    let encrypted = existing?.api_key_ciphertext ? { ciphertext: existing.api_key_ciphertext, iv: existing.api_key_iv } : null;
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (apiKey) {
      if (!apiKey.startsWith("sk-or-")) return new Response(JSON.stringify({ error: "Enter a valid OpenRouter key." }), { status: 400, headers: corsHeaders });
      encrypted = await encryptSecret(apiKey);
    }
    if (!encrypted) return new Response(JSON.stringify({ error: "Add your OpenRouter API key first." }), { status: 400, headers: corsHeaders });

    // Validate the supplied or previously saved key before persisting model changes.
    const { decryptSecret } = await import("../_shared/openrouter.ts");
    const plaintextKey = apiKey || (existing?.api_key_ciphertext && existing?.api_key_iv
      ? await decryptSecret(existing.api_key_ciphertext, existing.api_key_iv)
      : "");
    const testResponse = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + plaintextKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: textModel,
        messages: [{ role: "user", content: "Reply with OK." }],
        max_tokens: 5,
      }),
    });
    if (!testResponse.ok) {
      const detail = await testResponse.text().catch(() => "");
      console.error("OpenRouter key test failed:", testResponse.status, detail);
      return new Response(JSON.stringify({ error: testResponse.status === 401 ? "OpenRouter rejected this API key." : "OpenRouter connection test failed. Check the key, account balance, and selected text model." }), { status: 400, headers: corsHeaders });
    }

    const { error } = await db.from("ai_provider_settings").upsert({
      id: 1,
      api_key_ciphertext: encrypted.ciphertext,
      api_key_iv: encrypted.iv,
      transcription_model: transcriptionModel,
      text_model: textModel,
      updated_at: new Date().toISOString(),
      updated_by: admin.id,
    });
    if (error) throw error;
    return new Response(JSON.stringify({ success: true, configured: true }), { headers: corsHeaders });
  } catch (error) {
    console.error("AI settings error:", error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Unable to update AI settings." }), { status: 500, headers: corsHeaders });
  }
});
