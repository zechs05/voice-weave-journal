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

    // Validate the reconstructed WAV before forwarding it. Log metadata only,
    // never audio bytes, transcripts, authorization headers, or API keys.
    if (
      audioBuffer.length < 44 ||
      audioBuffer.toString("ascii", 0, 4) !== "RIFF" ||
      audioBuffer.toString("ascii", 8, 12) !== "WAVE" ||
      audioBuffer.toString("ascii", 12, 16) !== "fmt " ||
      audioBuffer.toString("ascii", 36, 40) !== "data"
    ) {
      console.error("ASR payload validation failed: invalid WAV container", {
        byteLength: audioBuffer.length,
      });
      return res.status(400).json({ error: "The recording did not arrive as a valid WAV file. Please record again." });
    }

    const wavFormat = audioBuffer.readUInt16LE(20);
    const wavChannels = audioBuffer.readUInt16LE(22);
    const wavSampleRate = audioBuffer.readUInt32LE(24);
    const wavBitsPerSample = audioBuffer.readUInt16LE(34);
    const wavDataBytes = audioBuffer.readUInt32LE(40);
    const wavDurationSeconds = wavSampleRate > 0 && wavChannels > 0 && wavBitsPerSample > 0
      ? wavDataBytes / (wavSampleRate * wavChannels * (wavBitsPerSample / 8))
      : 0;

    console.info("ASR WAV payload received", {
      byteLength: audioBuffer.length,
      format: wavFormat,
      channels: wavChannels,
      sampleRate: wavSampleRate,
      bitsPerSample: wavBitsPerSample,
      dataBytes: wavDataBytes,
      durationSeconds: Number(wavDurationSeconds.toFixed(2)),
    });

    if (
      wavFormat !== 1 ||
      wavChannels !== 1 ||
      wavSampleRate !== 16000 ||
      wavBitsPerSample !== 16 ||
      wavDataBytes + 44 !== audioBuffer.length
    ) {
      console.error("ASR WAV payload has unexpected PCM properties", {
        format: wavFormat,
        channels: wavChannels,
        sampleRate: wavSampleRate,
        bitsPerSample: wavBitsPerSample,
        dataBytes: wavDataBytes,
        actualDataBytes: audioBuffer.length - 44,
      });
      return res.status(400).json({ error: "The recording format was not prepared correctly. Please record again." });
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
