import { authenticate, handleCors, methodNotAllowed, readBody, type ApiRequest, type ApiResponse } from "./_lib/http";
import { getOpenRouterConfig, readOpenRouterError } from "./_lib/openrouter";

type Body = {
  text?: string;
  tone?: string;
  customPrompt?: string;
  language?: string;
  styleSamples?: string[];\n  model?: string;
};

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);

  try {
    const auth = await authenticate(req);
    if (!auth) return res.status(401).json({ error: "Unauthorized. Please sign in again." });

    const body = readBody<Body>(req.body);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) return res.status(400).json({ error: "No text provided." });
    if (text.length > 30000) return res.status(413).json({ error: "Text is too long to process in one request." });

    const config = getOpenRouterConfig();
    if (!config.apiKey) return res.status(503).json({ error: "OpenRouter is not configured. Add OPENROUTER_API_KEY in Vercel Environment Variables." });

    const tone = body.tone || "natural";
    const language = body.language || "English";
    const customPrompt = typeof body.customPrompt === "string" ? body.customPrompt.slice(0, 3000) : "";
    const styleSamples = Array.isArray(body.styleSamples)
      ? body.styleSamples.filter((sample): sample is string => typeof sample === "string").slice(0, 3).map(sample => sample.slice(0, 400))
      : [];

    const styleBlock = styleSamples.length
      ? `\n\nThe writer's natural voice samples (mirror their rhythm, vocabulary, sentence length, and tone. Do not copy phrases verbatim):\n---\n${styleSamples.map((sample, index) => `Sample ${index + 1}: ${sample}`).join("\n\n")}\n---`
      : "";

    let systemPrompt: string;
    let userMessage: string;

    if (customPrompt) {
      systemPrompt = "You are a helpful assistant that follows instructions precisely.";
      userMessage = `${customPrompt}\n\n${text}`;
    } else if (tone === "expand") {
      systemPrompt = `You are a journaling companion who expands short notes or bullet points into a flowing, first-person journal paragraph in ${language}.
Rules:
1. Keep the writer's voice. Do not invent facts or feelings beyond what's hinted at.
2. Turn bullets or fragments into 2–4 connected sentences per bullet, naturally.
3. Maintain authenticity. Never sound generic or coachy.
4. Output plain prose only, with no bullets or headings.${styleBlock}`;
      userMessage = `Expand these notes into a journal paragraph:\n\n${text}`;
    } else {
      systemPrompt = `You are a skilled editor that enhances journal entries while mirroring the writer's authentic voice.
Your task:
1. Fix grammar and spelling errors.
2. Improve clarity and flow.
3. Preserve the writer's personal voice, cadence, and word choices.
4. Keep tone ${tone}.
5. Add paragraph breaks for readability.
6. Do not add content that was not in the original.
Output language: ${language}.${styleBlock}`;
      userMessage = `Please enhance this journal entry:\n\n${text}`;
    }

    const selectedModel = typeof body.model === "string" && /^[a-zA-Z0-9._:/-]{1,180}$/.test(body.model) ? body.model : config.textModel;\n    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: selectedModel,
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userMessage }],
        max_tokens: customPrompt ? 100 : 2000,
        temperature: customPrompt ? 0.8 : 0.7,
      }),
    });

    if (!response.ok) {
      const message = await readOpenRouterError(response);
      return res.status(response.status === 402 || response.status === 429 ? response.status : 502).json({ error: message });
    }

    const result = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const enhancedText = result.choices?.[0]?.message?.content;
    if (!enhancedText) return res.status(502).json({ error: "The AI service returned an empty response." });
    return res.status(200).json({ enhancedText });
  } catch (error) {
    console.error("Vercel text enhancement endpoint error:", error);
    return res.status(500).json({ error: "Text enhancement service temporarily unavailable." });
  }
}
