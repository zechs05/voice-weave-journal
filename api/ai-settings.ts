import { authenticateAdmin, handleCors, methodNotAllowed, type ApiRequest, type ApiResponse } from "./_lib/http.js";

const TEXT_MODEL = "deepseek-flash";
const TRANSCRIPTION_MODEL = "deepseek-asr";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleCors(req, res)) return;
  if (req.method !== "GET" && req.method !== "POST") return methodNotAllowed(res, ["GET", "POST"]);

  try {
    const auth = await authenticateAdmin(req);
    if (!auth) return res.status(403).json({ error: "Administrator access required." });

    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        configured: false,
        models: {
          text: [{ id: TEXT_MODEL, name: "DeepSeek V4.1 Flash", contextLength: 1000000, promptPrice: null, completionPrice: null }],
          transcription: [{ id: TRANSCRIPTION_MODEL, name: "DeepSeek Speech-to-Text", contextLength: null, promptPrice: null, completionPrice: null }],
        },
        transcriptionModel: TRANSCRIPTION_MODEL,
        textModel: TEXT_MODEL,
        keyManagement: "vercel-environment",
        error: "DeepSeek is not configured. Add DEEPSEEK_API_KEY to Vercel Environment Variables and redeploy.",
      });
    }

    if (req.method === "GET") {
      return res.status(200).json({
        configured: true,
        models: {
          text: [{ id: TEXT_MODEL, name: "DeepSeek V4.1 Flash", contextLength: 1000000, promptPrice: null, completionPrice: null }],
          transcription: [{ id: TRANSCRIPTION_MODEL, name: "DeepSeek Speech-to-Text", contextLength: null, promptPrice: null, completionPrice: null }],
        },
        transcriptionModel: TRANSCRIPTION_MODEL,
        textModel: TEXT_MODEL,
        keyManagement: "vercel-environment",
      });
    }

    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: TEXT_MODEL,
        messages: [{ role: "user", content: "Reply with OK." }],
        max_tokens: 5,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("DeepSeek connection test failed:", response.status, detail.slice(0, 1000));
      if (response.status === 401) return res.status(502).json({ error: "DeepSeek rejected the API key. Check DEEPSEEK_API_KEY in Vercel." });
      return res.status(502).json({ error: `DeepSeek connection test failed (HTTP ${response.status}).` });
    }

    return res.status(200).json({ success: true, configured: true, transcriptionModel: TRANSCRIPTION_MODEL, textModel: TEXT_MODEL });
  } catch (error) {
    console.error("DeepSeek settings endpoint error:", error);
    return res.status(502).json({ error: "Unable to test the DeepSeek connection." });
  }
}
