import { authenticate, handleCors, methodNotAllowed, readBody, type ApiRequest, type ApiResponse } from "./_lib/http.js";

type Body = { audio?: string; format?: string; languageOverride?: string };

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);

  try {
    const auth = await authenticate(req);
    if (!auth) return res.status(401).json({ error: "Your session is invalid. Please sign in again." });

    const body = readBody<Body>(req.body);
    if (!body.audio || typeof body.audio !== "string") {
      return res.status(400).json({ error: "No audio data was received. Please record again." });
    }
    if (body.audio.length > 4_000_000) {
      return res.status(413).json({ error: "Recording is too long. Please record for 90 seconds or less and try again." });
    }
    if (body.format !== "wav") {
      return res.status(400).json({ error: "Audio must be converted to WAV before transcription." });
    }

    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: "DeepSeek is not configured. Add DEEPSEEK_API_KEY to Vercel Environment Variables and redeploy." });
    }

    const audioBuffer = Buffer.from(body.audio, "base64");
    if (!audioBuffer.length || audioBuffer.length > 3_000_000) {
      return res.status(413).json({ error: "Recording is too large. Please record a shorter note." });
    }

    const form = new FormData();
    form.append("file", new Blob([audioBuffer], { type: "audio/wav" }), "recording.wav");

    const response = await fetch("https://api.deepseek.com/v1/tools/asr", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(120_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("DeepSeek ASR failed:", response.status, detail.slice(0, 1200));
      if (response.status === 401) return res.status(502).json({ error: "DeepSeek rejected the API key. Check DEEPSEEK_API_KEY in Vercel." });
      if (response.status === 429) return res.status(429).json({ error: "DeepSeek is receiving too many requests. Please try again shortly." });
      if (response.status === 400) return res.status(502).json({ error: "DeepSeek could not read this WAV recording. Please record again." });
      return res.status(502).json({ error: `DeepSeek transcription failed (HTTP ${response.status}). Please try again.` });
    }

    const result = await response.json() as { text?: string; duration_ms?: number; request_id?: string };
    const text = typeof result.text === "string" ? result.text.trim() : "";
    if (!text) return res.status(502).json({ error: "DeepSeek returned an empty transcript. Please speak clearly and try again." });

    return res.status(200).json({ text, language: null, provider: "DeepSeek ASR", durationMs: result.duration_ms });
  } catch (error) {
    console.error("DeepSeek transcription endpoint error:", error);
    const message = error instanceof Error && error.name === "TimeoutError"
      ? "DeepSeek transcription timed out. Please try a shorter recording."
      : "The transcription request failed before a response arrived. Please try again.";
    return res.status(502).json({ error: message });
  }
}
