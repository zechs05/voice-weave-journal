export const DEFAULT_TRANSCRIPTION_MODEL = "qwen/qwen-audio-3.1-asr-flash";
export const DEFAULT_TEXT_MODEL = "qwen/qwen4-35b-a3b";

export function getOpenRouterConfig() {
  return {
    apiKey: process.env.OPENROUTER_API_KEY || "",
    transcriptionModel: process.env.OPENROUTER_TRANSCRIPTION_MODEL || DEFAULT_TRANSCRIPTION_MODEL,
    textModel: process.env.OPENROUTER_TEXT_MODEL || DEFAULT_TEXT_MODEL,
  };
}

export function detectLanguage(text: string): string | null {
  if (/[\u0600-\u06FF]/.test(text)) return "ar";
  if (/[\u0590-\u05FF]/.test(text)) return "he";
  if (/[\u4E00-\u9FFF]/.test(text)) return "zh";
  if (/[\u3040-\u30FF]/.test(text)) return "ja";
  if (/[\uAC00-\uD7AF]/.test(text)) return "ko";
  if (/[\u0400-\u04FF]/.test(text)) return "ru";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  return null;
}

export async function readOpenRouterError(response: Response): Promise<string> {
  const detail = await response.text().catch(() => "");
  console.error("OpenRouter request failed:", response.status, detail.slice(0, 1500));
  if (response.status === 401) return "OpenRouter rejected the API key. Check OPENROUTER_API_KEY in Vercel.";
  if (response.status === 402) return "Your OpenRouter balance or spending limit has been reached.";
  if (response.status === 429) return "OpenRouter rate limit reached. Please try again shortly.";
  return "OpenRouter request failed. Check your Vercel AI environment settings and selected model.";
}
