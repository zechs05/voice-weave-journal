import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getOpenRouterSettings } from "../_shared/openrouter.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

async function requireUser(req: Request) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
  const { data, error } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
  if (error || !data?.user) return null;
  return data.user;
}

function processBase64Chunks(base64String: string, chunkSize = 32768) {
  const chunks: Uint8Array[] = [];
  let position = 0;
  while (position < base64String.length) {
    const chunk = base64String.slice(position, position + chunkSize);
    const binaryChunk = atob(chunk);
    const bytes = new Uint8Array(binaryChunk.length);
    for (let i = 0; i < binaryChunk.length; i++) {
      bytes[i] = binaryChunk.charCodeAt(i);
    }
    chunks.push(bytes);
    position += chunkSize;
  }
  const totalLength = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

class UpstreamError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Primary transcription uses the administrator-configured OpenRouter model.
async function transcribeWithOpenRouter(
  binaryAudio: Uint8Array,
  format: string,
  languageOverride?: string,
): Promise<string> {
  const settings = await getOpenRouterSettings();
  let bytes = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < binaryAudio.length; i += chunkSize) {
    bytes += String.fromCharCode(...binaryAudio.subarray(i, i + chunkSize));
  }
  bytes = btoa(bytes);
  const response = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: "Bearer " + settings.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: settings.transcriptionModel,
      input_audio: { data: bytes, format },
      ...(languageOverride && languageOverride !== "auto" ? { language: languageOverride } : {}),
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("OpenRouter transcription error:", response.status, detail);
    if (response.status === 402) throw new UpstreamError("Your OpenRouter balance or spending limit has been reached.", 402);
    if (response.status === 429) throw new UpstreamError("OpenRouter rate limit reached. Please try again shortly.", 429);
    throw new UpstreamError("OpenRouter transcription failed. Check the API key and selected model in AI Settings.", 502);
  }
  const result = await response.json();
  const transcript = result.text || result.transcription || "";
  if (!transcript) throw new UpstreamError("The transcription service returned an empty transcript.", 502);
  return transcript;
}
// Swahili-only fallback: ElevenLabs Scribe
async function transcribeWithElevenLabs(binaryAudio: Uint8Array, format: string): Promise<string> {
  const ELEVENLABS_API_KEY = Deno.env.get('ELEVENLABS_API_KEY');
  if (!ELEVENLABS_API_KEY) throw new Error('ELEVENLABS_API_KEY is not configured');

  const formData = new FormData();
  const mimeType = format === "wav"
    ? "audio/wav"
    : format === "mp3"
      ? "audio/mpeg"
      : format === "m4a"
        ? "audio/mp4"
        : format === "ogg"
          ? "audio/ogg"
          : "audio/webm";
  const audioBuffer = new Uint8Array(binaryAudio).buffer;
  formData.append('file', new Blob([audioBuffer], { type: mimeType }), `audio.${format}`);
  formData.append('model_id', 'scribe_v2');
  formData.append('language_code', 'swa');
  formData.append('tag_audio_events', 'false');
  formData.append('diarize', 'false');

  const response = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': ELEVENLABS_API_KEY },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    console.error('ElevenLabs API error:', response.status, errorText);
    throw new Error('UPSTREAM_STT_ERROR');
  }

  const result = await response.json();
  return result.text;
}

// Lightweight script-based language detection so entries can render with the
// correct text direction without an extra model call.
function detectLanguage(text: string): string | null {
  const t = text || '';
  if (/[\u0600-\u06FF]/.test(t)) return 'ar';
  if (/[\u0590-\u05FF]/.test(t)) return 'he';
  if (/[\u4E00-\u9FFF]/.test(t)) return 'zh';
  if (/[\u3040-\u30FF]/.test(t)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(t)) return 'ko';
  if (/[\u0400-\u04FF]/.test(t)) return 'ru';
  if (/[\u0900-\u097F]/.test(t)) return 'hi';
  return null;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', Allow: 'POST, OPTIONS' },
    });
  }

  const user = await requireUser(req);
  if (!user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  try {
    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid request body');
      }
      body = parsed as Record<string, unknown>;
    } catch {
      throw new UpstreamError('Request body must be valid JSON.', 400);
    }
    const audio = body.audio;
    // `languageOverride` forces a language; plain `language` (the UI language) is
    // intentionally ignored so the spoken language is preserved.
    const languageOverride: string | undefined = body?.languageOverride;
    const format = typeof body?.format === "string" ? body.format.toLowerCase() : "webm";
    const supportedFormats = new Set(["wav", "webm", "ogg", "mp3", "m4a"]);
    const maxBase64Length = 20 * 1024 * 1024;

    if (typeof audio !== "string" || audio.length === 0) {
      throw new UpstreamError("No audio data provided", 400);
    }
    if (audio.length > maxBase64Length) {
      throw new UpstreamError("Audio file exceeds the 15 MB limit.", 413);
    }
    if (!supportedFormats.has(format)) {
      throw new UpstreamError("Unsupported audio format.", 415);
    }
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(audio) || audio.length % 4 !== 0) {
      throw new UpstreamError("Audio data is not valid base64.", 400);
    }
    if (languageOverride !== undefined &&
      (typeof languageOverride !== "string" || languageOverride.length > 16)) {
      throw new UpstreamError("Invalid language override.", 400);
    }

    console.log("Received audio format:", format, "Override:", languageOverride || "auto-detect");
    const binaryAudio = processBase64Chunks(audio);
    if (binaryAudio.length === 0 || binaryAudio.length > 15 * 1024 * 1024) {
      throw new UpstreamError("Audio file exceeds the 15 MB limit.", 413);
    }

    const authHeader = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!authHeader || !supabaseUrl || !supabaseAnonKey) {
      throw new UpstreamError("Usage service is temporarily unavailable.", 503);
    }
    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } },
    });
    const { data: reservation, error: reservationError } = await authClient.rpc("reserve_usage", {
      p_kind: "audio",
    });
    if (reservationError) {
      console.error("Audio usage reservation failed:", reservationError.message);
      throw new UpstreamError("Unable to verify your audio usage. Please try again.", 503);
    }
    if (!reservation?.allowed || !reservation?.reservation_id) {
      throw new UpstreamError("Free plan allows one audio entry per week. Upgrade to continue.", 429);
    }

    let text: string;
    try {
      text = await transcribeWithOpenRouter(binaryAudio, format, languageOverride);
    } catch (transcriptionError) {
      await authClient.rpc("release_usage_reservation", {
        p_reservation_id: reservation.reservation_id,
      });
      throw transcriptionError;
    }

    const detected = languageOverride && languageOverride !== 'auto'
      ? languageOverride
      : detectLanguage(text);

    return new Response(
      JSON.stringify({ text, language: detected, reservationId: reservation.reservation_id }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error in transcribe-audio function:', error);
    const status = error instanceof UpstreamError ? error.status : 500;
    const message = error instanceof UpstreamError
      ? error.message
      : error instanceof Error && error.message.startsWith('OpenRouter is not configured')
        ? error.message
        : 'Transcription service temporarily unavailable';
    return new Response(
      JSON.stringify({ error: message }),
      { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
