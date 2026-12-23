import { useEffect, useState } from "react";
import { KeyRound, CheckCircle2, AlertCircle, Loader2, ExternalLink } from "lucide-react";
import { callVercelAI } from "@/lib/vercelAI";
import { useToast } from "@/hooks/use-toast";

const DEFAULT_TRANSCRIPTION_MODEL = "qwen/qwen-audio-3.1-asr-flash";
const DEFAULT_TEXT_MODEL = "qwen/qwen4-35b-a3b";

type AISettings = {
  configured: boolean;
  transcriptionModel: string;
  textModel: string;
};

export default function AIProviderSettings() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<AISettings>({
    configured: false,
    transcriptionModel: DEFAULT_TRANSCRIPTION_MODEL,
    textModel: DEFAULT_TEXT_MODEL,
  });
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await callVercelAI<AISettings>("ai-settings", { method: "GET" });
        if (active) setSettings(data);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Unable to load AI settings.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const testConnection = async () => {
    setTesting(true);
    setError("");
    try {
      const data = await callVercelAI<AISettings & { success?: boolean }>("ai-settings", { method: "POST" });
      setSettings(data);
      toast({ title: "OpenRouter connected", description: "Vercel successfully reached OpenRouter." });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to test OpenRouter.";
      setError(message);
      toast({ title: "AI connection failed", description: message, variant: "destructive" });
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="glass-premium rounded-2xl p-5 space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
          <KeyRound className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-foreground">AI Provider</h2>
          <p className="text-xs text-muted-foreground">OpenRouter connection managed by Vercel</p>
        </div>
        <span className={`ml-auto text-xs font-medium ${settings.configured ? "text-emerald-600" : "text-amber-600"}`}>
          {loading ? "Loading" : settings.configured ? "Configured" : "Not configured"}
        </span>
      </div>

      <div className="rounded-xl border border-border bg-background/50 p-3 space-y-2">
        <p className="text-sm font-medium text-foreground">OpenRouter API key</p>
        <p className="text-xs text-muted-foreground">
          The key is stored as a private Vercel environment variable. The browser never receives the key.
        </p>
        <a
          href="https://vercel.com/zechs05s-projects/voice-weave-journal/settings/environment-variables"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 text-sm text-primary underline underline-offset-4"
        >
          Open Vercel Environment Variables <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium text-foreground">Transcription model</p>
        <p className="rounded-xl border border-border bg-background/70 px-3 py-3 text-sm text-foreground">{settings.transcriptionModel}</p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium text-foreground">Journal AI model</p>
        <p className="rounded-xl border border-border bg-background/70 px-3 py-3 text-sm text-foreground">{settings.textModel}</p>
      </div>

      {error && <div className="flex gap-2 text-sm text-destructive"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{error}</div>}
      {settings.configured && !error && <div className="flex gap-2 text-xs text-emerald-600"><CheckCircle2 className="w-4 h-4" />The server has an OpenRouter key configured.</div>}

      <button type="button" onClick={testConnection} disabled={loading || testing} className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
        {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
        {testing ? "Testing connection..." : "Test OpenRouter connection"}
      </button>
    </section>
  );
}
