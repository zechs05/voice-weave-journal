import { useEffect, useState } from "react";
import { KeyRound, Save, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

const DEFAULT_TRANSCRIPTION_MODEL = "qwen/qwen-audio-3.1-asr-flash";
const DEFAULT_TEXT_MODEL = "qwen/qwen4-35b-a3b";

export default function AIProviderSettings() {
  const { toast } = useToast();
  const [apiKey, setApiKey] = useState("");
  const [configured, setConfigured] = useState(false);
  const [transcriptionModel, setTranscriptionModel] = useState(DEFAULT_TRANSCRIPTION_MODEL);
  const [textModel, setTextModel] = useState(DEFAULT_TEXT_MODEL);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const { data, error: invokeError } = await supabase.functions.invoke("ai-settings", { method: "GET" });
      if (!active) return;
      if (invokeError || data?.error) {
        setError(data?.error || invokeError?.message || "Unable to load AI settings.");
      } else {
        setConfigured(Boolean(data?.configured));
        setTranscriptionModel(data?.transcriptionModel || DEFAULT_TRANSCRIPTION_MODEL);
        setTextModel(data?.textModel || DEFAULT_TEXT_MODEL);
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, []);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("ai-settings", {
        method: "POST",
        body: { apiKey: apiKey.trim(), transcriptionModel, textModel },
      });
      if (invokeError || data?.error) throw new Error(data?.error || invokeError?.message || "Unable to save AI settings.");
      setConfigured(true);
      setApiKey("");
      toast({ title: "AI settings saved", description: "OpenRouter connection verified successfully." });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to save AI settings.";
      setError(message);
      toast({ title: "AI settings failed", description: message, variant: "destructive" });
    } finally {
      setSaving(false);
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
          <p className="text-xs text-muted-foreground">Shared OpenRouter configuration</p>
        </div>
        <span className={`ml-auto text-xs font-medium ${configured ? "text-emerald-600" : "text-amber-600"}`}>
          {loading ? "Loading" : configured ? "Connected" : "Not configured"}
        </span>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-foreground" htmlFor="openrouter-key">OpenRouter API key</label>
        <input
          id="openrouter-key"
          type="password"
          autoComplete="new-password"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          placeholder={configured ? "Saved securely. Enter a new key to replace it." : "sk-or-..."}
          className="w-full rounded-xl border border-border bg-background/70 px-3 py-3 text-sm"
        />
        <p className="text-xs text-muted-foreground">The key is encrypted on the server. It is never returned to the browser.</p>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-foreground" htmlFor="transcription-model">Transcription model</label>
        <select id="transcription-model" value={transcriptionModel} onChange={(event) => setTranscriptionModel(event.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-3 text-sm">
          <option value={DEFAULT_TRANSCRIPTION_MODEL}>Qwen Audio 3.1 ASR Flash</option>
        </select>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-foreground" htmlFor="text-model">Journal AI model</label>
        <select id="text-model" value={textModel} onChange={(event) => setTextModel(event.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-3 text-sm">
          <option value={DEFAULT_TEXT_MODEL}>Qwen4 35B A3B</option>
          <option value="deepseek/deepseek-v4.1-flash">DeepSeek V4.1 Flash</option>
        </select>
      </div>

      {error && <div className="flex gap-2 text-sm text-destructive"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{error}</div>}
      {configured && !error && <div className="flex gap-2 text-xs text-emerald-600"><CheckCircle2 className="w-4 h-4" />Your shared AI provider is configured.</div>}

      <button type="button" onClick={save} disabled={loading || saving || (!configured && !apiKey.trim())} className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        {saving ? "Testing and saving..." : "Test connection and save"}
      </button>
    </section>
  );
}
