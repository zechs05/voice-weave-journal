import { useEffect, useState } from "react";
import { KeyRound, CheckCircle2, AlertCircle, Loader2, ExternalLink, RefreshCw } from "lucide-react";
import { callVercelAI, saveSelectedAIModels } from "@/lib/vercelAI";
import { useToast } from "@/hooks/use-toast";

type ModelOption = { id: string; name: string; contextLength: number | null; promptPrice: string | null; completionPrice: string | null };
type AISettings = { configured: boolean; transcriptionModel: string; textModel: string; models: { text: ModelOption[]; transcription: ModelOption[] } };
const EMPTY_MODELS = { text: [], transcription: [] };

export default function AIProviderSettings() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<AISettings>({ configured: false, transcriptionModel: "deepseek-asr", textModel: "deepseek-flash", models: EMPTY_MODELS });
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");

  const loadSettings = async () => {
    setLoading(true); setError("");
    try {
      const data = await callVercelAI<AISettings>("ai-settings", { method: "GET" });
      setSettings({ ...data, models: data.models || EMPTY_MODELS });
      saveSelectedAIModels({ transcriptionModel: data.transcriptionModel, textModel: data.textModel });
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to load DeepSeek settings."); }
    finally { setLoading(false); }
  };

  useEffect(() => { void loadSettings(); }, []);

  const testConnection = async () => {
    setTesting(true); setError("");
    try {
      const data = await callVercelAI<{ success?: boolean; configured: boolean; textModel: string }>("ai-settings", { method: "POST", body: {} });
      setSettings((current) => ({ ...current, configured: data.configured }));
      toast({ title: "DeepSeek connected", description: "DeepSeek V4.1 Flash connection test passed." });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to test DeepSeek.";
      setError(message); toast({ title: "AI connection failed", description: message, variant: "destructive" });
    } finally { setTesting(false); }
  };

  return (
    <section className="glass-premium rounded-2xl p-5 space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center"><KeyRound className="w-5 h-5 text-primary" /></div>
        <div><h2 className="text-lg font-bold text-foreground">AI Provider</h2><p className="text-xs text-muted-foreground">DeepSeek services managed through Vercel</p></div>
        <span className={"ml-auto text-xs font-medium " + (settings.configured ? "text-emerald-600" : "text-amber-600")}>{loading ? "Checking" : settings.configured ? "Connected" : "Not configured"}</span>
      </div>
      <div className="rounded-xl border border-border bg-background/50 p-3 space-y-2">
        <p className="text-sm font-medium text-foreground">DeepSeek API key</p>
        <p className="text-xs text-muted-foreground">The key stays on the Vercel server. The browser never receives or stores the key.</p>
        <a href="https://vercel.com/zechs05s-projects/voice-weave-journal/settings/environment-variables" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm text-primary underline underline-offset-4">Open Vercel Environment Variables <ExternalLink className="w-3 h-3" /></a>
      </div>
      <div className="rounded-xl border border-border bg-background/50 p-3 space-y-1"><p className="text-sm font-medium text-foreground">Voice transcription</p><p className="text-sm text-muted-foreground">DeepSeek Speech-to-Text. Audio is converted to WAV before upload.</p></div>
      <div className="rounded-xl border border-border bg-background/50 p-3 space-y-1"><p className="text-sm font-medium text-foreground">Journal AI model</p><p className="text-sm text-muted-foreground">DeepSeek V4.1 Flash, model ID: deepseek-flash.</p></div>
      {error && <div className="flex gap-2 text-sm text-destructive"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{error}</div>}
      {settings.configured && !error && <div className="flex gap-2 text-xs text-emerald-600"><CheckCircle2 className="w-4 h-4" />Vercel has securely loaded the DeepSeek API key.</div>}
      <div className="flex gap-2">
        <button type="button" onClick={() => void loadSettings()} disabled={loading || testing} className="rounded-xl border border-border px-4 py-3 text-foreground disabled:opacity-50" aria-label="Refresh DeepSeek status"><RefreshCw className={"w-4 h-4 " + (loading ? "animate-spin" : "")} /></button>
        <button type="button" onClick={testConnection} disabled={loading || testing} className="flex-1 rounded-xl bg-primary text-primary-foreground py-3 font-semibold flex items-center justify-center gap-2 disabled:opacity-50">{testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}{testing ? "Testing connection..." : "Test DeepSeek connection"}</button>
      </div>
    </section>
  );
}
