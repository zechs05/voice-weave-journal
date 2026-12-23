import { authenticate, handleCors, methodNotAllowed, readBody, type ApiRequest, type ApiResponse } from "./_lib/http";
import { detectLanguage, getOpenRouterConfig, readOpenRouterError } from "./_lib/openrouter";

type Body = { audio?: string; format?: string; languageOverride?: string; model?: string };

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);

  try {
    const auth = await authenticate(req);
    if (!auth) return res.status(401).json({ error: "Unauthorized. Please sign in again." });

    const body = readBody<Body>(req.body);
    if (!body.audio || typeof body.audio !== "string") return res.status(400).json({ error: "No audio data provided." });
    if (body.audio.length > 4_000_000) return res.status(413).json({ error: "Audio recording is too large. Please record a shorter note and try again." });

    const config = getOpenRouterConfig();
    if (!config.apiKey) return res.status(503).json({ error: "OpenRouter is not configured. Add OPENROUTER_API_KEY in Vercel Environment Variables." });

    const languageOverride = body.languageOverride;
    const allowedFormats = new Set(["webm", "m4a", "ogg", "wav", "mp3", "flac", "aac"]);
    const audioFormat = typeof body.format === "string" && allowedFormats.has(body.format.toLowerCase())
      ? body.format.toLowerCase()
      : "webm";
    const selectedModel = typeof body.model === "string" && /^[a-zA-Z0-9._:/-]{1,180}$/.test(body.model) ? body.model : config.transcriptionModel;
    const response = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.APP_URL || "https://weave-journal.lovable.app",
        "X-Title": "Voice Weave Journal",
      },
      body: JSON.stringify({
        model: selectedModel,
        input_audio: { data: body.audio, format: audioFormat },
        ...(languageOverride && languageOverride !== "auto" ? { language: languageOverride } : {}),
      }),
    });

    if (!response.ok) {
      const message = await readOpenRouterError(response);
      return res.status(response.status === 402 || response.status === 429 ? response.status : 502).json({ error: message });
    }

    const result = await response.json() as { text?: string; transcription?: string };
    const text = result.text || result.transcription || "";
    if (!text) return res.status(502).json({ error: "The transcription service returned an empty transcript." });

    const language = languageOverride && languageOverride !== "auto" ? languageOverride : detectLanguage(text);
    return res.status(200).json({ text, language });
  } catch (error) {
    console.error("Vercel transcription endpoint error:", error);
    return res.status(500).json({ error: "Transcription service temporarily unavailable." });
  }
}
