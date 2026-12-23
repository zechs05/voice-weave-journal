import { useEffect, useState } from "react";
import { KeyRound, CheckCircle2, AlertCircle, Loader2, ExternalLink, RefreshCw } from "lucide-react";
import { callVercelAI, getSelectedAIModels, saveSelectedAIModels } from "@/lib/vercelAI";
import { useToast } from "@/hooks/use-toast";

type ModelOption = {
  id: string;
  name: string;
  contextLength: number | null;
  promptPrice: string | null;
  completionPrice: string | null;
};

type AISettings = {
  configured: boolean;
  transcriptionModel: string;
  textModel: string;
  models: {
    text: ModelOption[];
    transcription: ModelOption[];
  };
};

const EMPTY_MODELS = { text: [], transcription: [] };

function modelLabel(model: ModelOption) {
  const price = model.promptPrice && model.completionPrice
    ? ` · input $${(Number(model.promptPrice) * 1_000_000).toFixed(2)}/M`
    : "";
  return `${model.name} (${model.id})${price}`;
}

export default function AIProviderSettings() {
  const { toast } = useToast();
  const stored = getSelectedAIModels();
  const [settings, setSettings] = useState<AISettings>({
    configured: false,
    transcriptionModel: stored.transcriptionModel || "",
    textModel: stored.textModel || "",
    models: EMPTY_MODELS,
  });
  const [selectedTranscriptionModel, setSelectedTranscriptionModel] = useState(stored.transcriptionModel || "");
  const [selectedTextModel, setSelectedTextModel] = useState(stored.textModel || "");
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");

  const loadSettings = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await callVercelAI<AISettings>("ai-settings", { method: "GET" });
      setSettings({ ...data, models: data.models || EMPTY_MODELS });
      const saved = getSelectedAIModels();
      const availableTranscription = data.models?.transcription || [];
      const availableText = data.models?.text || [];
      const transcription = availableTranscription.some((model) => model.id === saved.transcriptionModel)
        ? saved.transcriptionModel!
        : availableTranscription.some((model) => model.id === data.transcriptionModel)
          ? data.transcriptionModel
          : availableTranscription[0]?.id || data.transcriptionModel;
      const text = availableText.some((model) => model.id === saved.textModel)
        ? saved.textModel!
        : availableText.some((model) => model.id === data.textModel)
          ? data.textModel
          : availableText[0]?.id || data.textModel;
      setSelectedTranscriptionModel(transcription);
      setSelectedTextModel(text);
      saveSelectedAIModels({ transcriptionModel: transcription, textModel: text });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load models from OpenRouter.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const saveModelSelection = (kind: "text" | "transcription", value: string) => {
    const next = {
      transcriptionModel: kind === "transcription" ? value : selectedTranscriptionModel,
      textModel: kind === "text" ? value : selectedTextModel,
    };
    if (kind === "transcription") setSelectedTranscriptionModel(value);
    else setSelectedTextModel(value);
    saveSelectedAIModels(next);
    toast({ title: "Model selection saved", description: "Your selection is saved in this browser." });
  };

  const testConnection = async () => {
    setTesting(true);
    setError("");
    try {
      const data = await callVercelAI<{ success?: boolean; configured: boolean; textModel: string }>("ai-settings", {
        method: "POST",
        body: { textModel: selectedTextModel },
      });
      setSettings((current) => ({ ...current, configured: data.configured }));
      toast({ title: "OpenRouter connected", description: `Successfully tested ${data.textModel}.` });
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
          <p className="text-xs text-muted-foreground">OpenRouter models managed through Vercel</p>
        </div>
        <span className={`ml-auto text-xs font-medium ${settings.configured ? "text-emerald-600" : "text-amber-600"}`}>
          {loading ? "Loading" : settings.configured ? "Connected" : "Not configured"}
        </span>
      </div>

      <div className="rounded-xl border border-border bg-background/50 p-3 space-y-2">
        <p className="text-sm font-medium text-foreground">OpenRouter API key</p>
        <p className="text-xs text-muted-foreground">The API key is read only by the Vercel server. The browser never receives or stores the key.</p>
        <a href="https://vercel.com/zechs05s-projects/voice-weave-journal/settings/environment-variables" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm text-primary underline underline-offset-4">
          Open Vercel Environment Variables <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-foreground">Transcription model</p>
          <span className="text-xs text-muted-foreground">{settings.models.transcription.length} available</span>
        </div>
        <select value={selectedTranscriptionModel} onChange={(event) => saveModelSelection("transcription", event.target.value)} disabled={loading || settings.models.transcription.length === 0} className="w-full rounded-xl border border-border bg-background px-3 py-3 text-sm text-foreground disabled:opacity-50">
          {settings.models.transcription.length === 0 && <option value="">No audio models returned</option>}
          {settings.models.transcription.map((model) => <option key={model.id} value={model.id}>{modelLabel(model)}</option>)}
        </select>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-foreground">Journal AI model</p>
          <span className="text-xs text-muted-foreground">{settings.models.text.length} available</span>
        </div>
        <select value={selectedTextModel} onChange={(event) => saveModelSelection("text", event.target.value)} disabled={loading || settings.models.text.length === 0} className="w-full rounded-xl border border-border bg-background px-3 py-3 text-sm text-foreground disabled:opacity-50">
          {settings.models.text.length === 0 && <option value="">No text models returned</option>}
          {settings.models.text.map((model) => <option key={model.id} value={model.id}>{modelLabel(model)}</option>)}
        </select>
      </div>

      {error && <div className="flex gap-2 text-sm text-destructive"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{error}</div>}
      {settings.configured && !error && <div className="flex gap-2 text-xs text-emerald-600"><CheckCircle2 className="w-4 h-4" />Vercel has securely loaded the OpenRouter API key.</div>}

      <div className="flex gap-2">
        <button type="button" onClick={() => void loadSettings()} disabled={loading || testing} className="rounded-xl border border-border px-4 py-3 text-foreground disabled:opacity-50" aria-label="Refresh models">
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
        <button type="button" onClick={testConnection} disabled={loading || testing || !selectedTextModel} className="flex-1 rounded-xl bg-primary text-primary-foreground py-3 font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
          {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
          {testing ? "Testing connection..." : "Test OpenRouter connection"}
        </button>
      </div>
    </section>
  );
}
