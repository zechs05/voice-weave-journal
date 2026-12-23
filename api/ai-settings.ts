import { authenticateAdmin, methodNotAllowed, type ApiRequest, type ApiResponse } from "./_lib/http";
import { getOpenRouterConfig, readOpenRouterError } from "./_lib/openrouter";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") return methodNotAllowed(res, ["GET", "POST"]);

  try {
    const auth = await authenticateAdmin(req);
    if (!auth) return res.status(403).json({ error: "Administrator access required. Please sign in with an administrator account." });

    const config = getOpenRouterConfig();
    if (req.method === "GET") {
      return res.status(200).json({
        configured: Boolean(config.apiKey),
        transcriptionModel: config.transcriptionModel,
        textModel: config.textModel,
        keyManagement: "vercel-environment",
      });
    }

    if (!config.apiKey) {
      return res.status(503).json({
        error: "OpenRouter is not configured. Add OPENROUTER_API_KEY in Vercel Project Settings → Environment Variables, then redeploy.",
        configured: false,
      });
    }

    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.APP_URL || "https://voice-weave-journal.vercel.app",
        "X-Title": "Voice Weave Journal",
      },
      body: JSON.stringify({
        model: config.textModel,
        messages: [{ role: "user", content: "Reply with OK." }],
        max_tokens: 5,
      }),
    });

    if (!response.ok) {
      const message = await readOpenRouterError(response);
      return res.status(response.status === 401 ? 502 : response.status).json({ error: message, configured: false });
    }

    return res.status(200).json({ success: true, configured: true, transcriptionModel: config.transcriptionModel, textModel: config.textModel });
  } catch (error) {
    console.error("AI settings endpoint error:", error);
    return res.status(500).json({ error: "Unable to test the OpenRouter connection." });
  }
}
