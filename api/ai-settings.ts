import { authenticateAdmin, handleCors, methodNotAllowed, readBody, type ApiRequest, type ApiResponse } from "./_lib/http";
import { getOpenRouterConfig, readOpenRouterError } from "./_lib/openrouter";

type OpenRouterModel = {
  id: string;
  name?: string;
  description?: string;
  context_length?: number;
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
  pricing?: {
    prompt?: string;
    completion?: string;
  };
};

type ModelOption = {
  id: string;
  name: string;
  contextLength: number | null;
  promptPrice: string | null;
  completionPrice: string | null;
};

function modelOption(model: OpenRouterModel): ModelOption {
  return {
    id: model.id,
    name: model.name || model.id,
    contextLength: typeof model.context_length === "number" ? model.context_length : null,
    promptPrice: model.pricing?.prompt ?? null,
    completionPrice: model.pricing?.completion ?? null,
  };
}

function isTextModel(model: OpenRouterModel): boolean {
  const input = model.architecture?.input_modalities ?? [];
  const output = model.architecture?.output_modalities ?? [];
  return input.includes("text") && output.includes("text");
}

function isAudioInputModel(model: OpenRouterModel): boolean {
  const input = model.architecture?.input_modalities ?? [];
  const output = model.architecture?.output_modalities ?? [];
  return input.includes("audio") && output.includes("transcription");
}

async function fetchModels(apiKey: string, modality: "text" | "transcription"): Promise<OpenRouterModel[]> {
  const response = await fetch(`https://openrouter.ai/api/v1/models?output_modalities=${modality}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (!response.ok) {
    const message = await readOpenRouterError(response);
    throw new Error(message);
  }

  const result = await response.json() as { data?: OpenRouterModel[] };
  return Array.isArray(result.data) ? result.data.filter((model) => typeof model.id === "string") : [];
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleCors(req, res)) return;
  if (req.method !== "GET" && req.method !== "POST") return methodNotAllowed(res, ["GET", "POST"]);

  try {
    const auth = await authenticateAdmin(req);
    if (!auth) return res.status(403).json({ error: "Administrator access required. Please sign in with an administrator account." });

    const config = getOpenRouterConfig();
    if (!config.apiKey) {
      return res.status(503).json({
        configured: false,
        models: { text: [], transcription: [] },
        transcriptionModel: config.transcriptionModel,
        textModel: config.textModel,
        keyManagement: "vercel-environment",
        error: "OpenRouter is not configured. Add OPENROUTER_API_KEY in Vercel Project Settings → Environment Variables, then redeploy.",
      });
    }

    if (req.method === "GET") {
      const [textCatalog, transcriptionCatalog] = await Promise.all([
        fetchModels(config.apiKey, "text"),
        fetchModels(config.apiKey, "transcription"),
      ]);
      const textModels = textCatalog
        .filter(isTextModel)
        .map(modelOption)
        .sort((a, b) => a.name.localeCompare(b.name));
      const transcriptionModels = transcriptionCatalog
        .filter(isAudioInputModel)
        .map(modelOption)
        .sort((a, b) => a.name.localeCompare(b.name));

      return res.status(200).json({
        configured: true,
        models: { text: textModels, transcription: transcriptionModels },
        transcriptionModel: config.transcriptionModel,
        textModel: config.textModel,
        keyManagement: "vercel-environment",
      });
    }

    const body = readBody<{ textModel?: string }>(req.body);
    const selectedModel = typeof body.textModel === "string" && /^[a-zA-Z0-9._:/-]{1,180}$/.test(body.textModel)
      ? body.textModel
      : config.textModel;

    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.APP_URL || "https://voice-weave-journal.vercel.app",
        "X-Title": "Voice Weave Journal",
      },
      body: JSON.stringify({
        model: selectedModel,
        messages: [{ role: "user", content: "Reply with OK." }],
        max_tokens: 5,
      }),
    });

    if (!response.ok) {
      const message = await readOpenRouterError(response);
      return res.status(response.status === 401 ? 502 : response.status).json({ error: message, configured: false });
    }

    return res.status(200).json({
      success: true,
      configured: true,
      transcriptionModel: config.transcriptionModel,
      textModel: selectedModel,
    });
  } catch (error) {
    console.error("AI settings endpoint error:", error);
    return res.status(502).json({
      error: error instanceof Error ? error.message : "Unable to query OpenRouter models.",
    });
  }
}
