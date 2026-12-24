import { supabase } from "@/integrations/supabase/client";
import { callVercelAI } from "@/lib/vercelAI";
import { getLanguageName, type AppLanguage } from "@/contexts/LanguageContext";

export const useJournalAPI = (appLanguage?: AppLanguage) => {
  const langName = getLanguageName(appLanguage || "en");

  const requireCurrentUser = async () => {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) throw new Error("You must be signed in to access journal media.");
    return user;
  };
  const requireOwnedEntry = async (entryId: string) => {
    const user = await requireCurrentUser();
    const { data, error } = await supabase
      .from("journal_entries")
      .select("id")
      .eq("id", entryId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (error || !data) {
      throw new Error("Journal entry not found or access denied.");
    }

    return user;
  };

  const transcribeAudio = async (
    audioBlob: Blob,
    languageOverride?: string
  ): Promise<{ text: string; detectedLanguage: string | null; reservationId: string }> => {
    // DeepSeek ASR accepts 16-bit PCM WAV or Ogg Opus. Convert iPhone Safari
    // recordings to mono 16 kHz WAV before sending them to the Vercel API.
    const audioContext = new AudioContext();
    let decoded: AudioBuffer;
    try {
      decoded = await audioContext.decodeAudioData(await audioBlob.arrayBuffer());
    } catch {
      throw new Error("Your browser could not decode this recording. Please record again.");
    } finally {
      await audioContext.close();
    }

    if (decoded.duration > 90) {
      throw new Error("Please keep recordings to 90 seconds or less for this test.");
    }

    const targetRate = 16000;
    const outputLength = Math.ceil(decoded.duration * targetRate);
    const mono = new Float32Array(outputLength);
    for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
      const source = decoded.getChannelData(channel);
      const ratio = decoded.sampleRate / targetRate;
      for (let i = 0; i < outputLength; i++) {
        const sourceIndex = i * ratio;
        const left = Math.floor(sourceIndex);
        const right = Math.min(left + 1, source.length - 1);
        const fraction = sourceIndex - left;
        mono[i] += ((source[left] || 0) * (1 - fraction) + (source[right] || 0) * fraction) / decoded.numberOfChannels;
      }
    }

    const wavBuffer = new ArrayBuffer(44 + outputLength * 2);
    const view = new DataView(wavBuffer);
    const writeString = (offset: number, value: string) => {
      for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
    };
    writeString(0, "RIFF");
    view.setUint32(4, 36 + outputLength * 2, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, "data");
    view.setUint32(40, outputLength * 2, true);
    for (let i = 0; i < outputLength; i++) {
      const sample = Math.max(-1, Math.min(1, mono[i]));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }

    const wavBlob = new Blob([wavBuffer], { type: "audio/wav" });
    const reader = new FileReader();
    const base64Promise = new Promise<string>((resolve, reject) => {
      reader.onloadend = () => {
        const result = reader.result as string;
        resolve(result.split(",")[1] || "");
      };
      reader.onerror = () => reject(new Error("Unable to prepare the recording for transcription."));
    });
    reader.readAsDataURL(wavBlob);
    const base64Audio = await base64Promise;

    const data = await callVercelAI<{ text: string; language?: string | null; reservationId: string }>("transcribe-audio", {
      body: { audio: base64Audio, format: "wav", languageOverride },
    });
    if (!data.reservationId) throw new Error("Audio usage reservation was not created. Please try again.");
    return { text: data.text, detectedLanguage: data.language ?? null, reservationId: data.reservationId };
  };


  const fetchStyleSamples = async (): Promise<string[]> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];
      const { data } = await supabase
        .from('journal_entries')
        .select('enhanced_text, original_transcription')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(3);
      return (data || [])
        .map((r: any) => r.enhanced_text || r.original_transcription || '')
        .filter(Boolean);
    } catch (err) {
      console.error('fetchStyleSamples error:', err);
      return [];
    }
  };

  const enhanceText = async (text: string, tone: string = 'natural'): Promise<string> => {
    const styleSamples = await fetchStyleSamples();
    const data = await callVercelAI<{ enhancedText: string }>("enhance-text", {
      body: { text, tone, language: langName, styleSamples },
    });
    return data.enhancedText;
  };

  const expandText = async (text: string): Promise<string> => {
    const styleSamples = await fetchStyleSamples();
    const data = await callVercelAI<{ enhancedText: string }>("enhance-text", {
      body: { text, tone: 'expand', language: langName, styleSamples },
    });
    return data.enhancedText;
  };

  const generateTitle = async (text: string): Promise<string> => {
    const data = await callVercelAI<{ enhancedText: string }>("enhance-text", {
      body: {
        text,
        tone: 'title',
        customPrompt: 'Generate a short, evocative title (3-6 words max) for this journal entry. Return ONLY the title, nothing else:',
      },
    });
    return data.enhancedText.replace(/["']/g, '').trim();
  };

  const detectMood = async (text: string): Promise<string> => {
    const data = await callVercelAI<{ enhancedText: string }>("enhance-text", {
      body: {
        text,
        tone: 'mood-detect',
        customPrompt: 'Analyze the sentiment of this journal entry and respond with EXACTLY one word from this list: happy, good, fine, sad, unhappy. Nothing else, just the single word:',
      },
    });

    const mood = data.enhancedText.trim().toLowerCase();
    const validMoods = ['happy', 'good', 'fine', 'sad', 'unhappy'];
    return validMoods.includes(mood) ? mood : 'fine';
  };

  const translateText = async (text: string, targetLanguage: string): Promise<string> => {
    const { data, error } = await supabase.functions.invoke('translate-text', {
      body: { text, targetLanguage },
    });

    if (error) throw new Error(error.message);
    if (data.error) throw new Error(data.error);
    
    return data.translatedText;
  };

  const generateVoice = async (text: string, entryId?: string, textType?: 'entry' | 'reflection'): Promise<string> => {
    // Verify ownership before reading cached media for an entry.
    if (entryId) await requireOwnedEntry(entryId);

    // Check cache first if entryId is provided
    // IMPORTANT: Only use voice-cache/ paths (AI-generated), never raw recordings
    if (entryId) {
      const { data: entry } = await supabase
        .from('journal_entries')
        .select('audio_url, reflection_audio_url')
        .eq('id', entryId)
        .single();

      const cachedPath = textType === 'reflection' 
        ? (entry as any)?.reflection_audio_url 
        : entry?.audio_url;

      if (cachedPath && cachedPath.startsWith('voice-cache/')) {
        console.log('Using cached AI voice from storage:', cachedPath);
        const { data: signedData } = await supabase.storage
          .from('journal-audio')
          .createSignedUrl(cachedPath, 3600);
        if (signedData?.signedUrl) {
          return signedData.signedUrl;
        }
      }
    }

    // Use a standard AI voice selected by language and account preference.
    let userGender = 'male';
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('gender')
        .eq('id', user.id)
        .single();
      if ((profile as any)?.gender) userGender = (profile as any).gender;
    }

    const { data, error } = await supabase.functions.invoke('generate-voice', {
      body: { text, entryId, textType, language: appLanguage || 'en', gender: userGender },
    });

    if (error) throw new Error(error.message);
    if (data.error) throw new Error(data.error);
    
    return `data:audio/mpeg;base64,${data.audioContent}`;
  };

  const generateSoulReflection = async (entryText: string): Promise<string> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Not authenticated');

    const { data: profile } = await supabase
      .from('profiles')
      .select('goals, fears, strengths, worldview, soul_profile_summary')
      .eq('id', user.id)
      .single();

    const { data, error } = await supabase.functions.invoke('generate-soul-reflection', {
      body: {
        entryText,
        goals: profile?.goals || [],
        fears: (profile as any)?.fears || [],
        strengths: (profile as any)?.strengths || [],
        worldview: (profile as any)?.worldview || null,
        soulProfileSummary: (profile as any)?.soul_profile_summary || null,
        language: langName,
      },
    });

    if (error) throw new Error(error.message);
    if (data.error) throw new Error(data.error);

    // Store mode as prefix: [MODE]reflection text
    const mode = data.mode || 'blend';
    return `[${mode.toUpperCase()}]${data.reflection}`;
  };


  const uploadPhoto = async (file: File, userId: string): Promise<string> => {
    const user = await requireCurrentUser();
    if (user.id !== userId) throw new Error("You can only upload photos to your own journal.");
    const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/heic"]);
    if (!allowedTypes.has(file.type)) throw new Error("Choose a JPG, PNG, WebP, or HEIC image.");
    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      throw new Error("Photo must be smaller than 10 MB.");
    }
    const extensionByType: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/heic": "heic",
    };
    const fileName = `${user.id}/${Date.now()}.${extensionByType[file.type]}`;
    
    const { data, error } = await supabase.storage
      .from('journal-photos')
      .upload(fileName, file, {
        contentType: file.type,
      });

    if (error) throw new Error(error.message);
    
    return data.path;
  };

  const saveEntry = async (entry: {
    userId: string;
    title?: string;
    originalTranscription: string;
    enhancedText: string;
    mood: string;
    moodScore?: number | null;
    playbackLanguage: string;
    richContent?: string | null;
    weather?: any;
    location?: any;
    timeOfDay?: string | null;
    durationSeconds?: number | null;
    detectedLanguage?: string | null;
    entryType?: "text" | "audio";
    usageReservationId?: string | null;
  }) => {
    const user = await requireCurrentUser();
    if (user.id !== entry.userId) {
      throw new Error("You can only save entries to your own journal.");
    }

    const { data, error } = await supabase
      .from('journal_entries')
      .insert({
        user_id: entry.userId,
        title: entry.title,
        original_transcription: entry.originalTranscription,
        enhanced_text: entry.enhancedText,
        mood: entry.mood,
        mood_score: entry.moodScore ?? null,
        playback_language: entry.playbackLanguage,
        rich_content: entry.richContent ?? null,
        weather: entry.weather ?? null,
        location: entry.location ?? null,
        time_of_day: entry.timeOfDay ?? null,
        duration_seconds: entry.durationSeconds ?? null,
        detected_language: entry.detectedLanguage ?? null,
        entry_type: entry.entryType ?? "text",
        usage_reservation_id: entry.usageReservationId ?? null,
      } as any)
      .select()
      .single();

    if (error) {
      if (entry.usageReservationId) {
        await supabase.rpc("release_usage_reservation", {
          p_reservation_id: entry.usageReservationId,
        });
      }
      throw new Error(error.message);
    }

    return data;
  };

  const saveEntryMedia = async (entryId: string, mediaType: 'audio' | 'photo', storagePath: string) => {
    await requireOwnedEntry(entryId);
    const { error } = await supabase
      .from('entry_media')
      .insert({
        entry_id: entryId,
        media_type: mediaType,
        storage_path: storagePath,
      });

    if (error) throw new Error(error.message);
  };

  const getEntries = async (userId: string) => {
    const user = await requireCurrentUser();
    if (user.id !== userId) throw new Error("You can only read your own journal entries.");
    const { data, error } = await supabase
      .from('journal_entries')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);
    
    return data;
  };

  const getEntryMedia = async (entryId: string) => {
    await requireOwnedEntry(entryId);
    const { data, error } = await supabase
      .from('entry_media')
      .select('*')
      .eq('entry_id', entryId);

    if (error) throw new Error(error.message);
    
    return data;
  };

  const getEntryById = async (entryId: string) => {
    await requireOwnedEntry(entryId);
    const { data, error } = await supabase
      .from('journal_entries')
      .select('*')
      .eq('id', entryId)
      .single();

    if (error) throw new Error(error.message);
    
    return data;
  };

  const deleteEntry = async (entryId: string) => {
    await requireOwnedEntry(entryId);
    // First delete associated media
    const { error: mediaError } = await supabase
      .from('entry_media')
      .delete()
      .eq('entry_id', entryId);

    if (mediaError) throw new Error(mediaError.message);

    // Then delete the entry
    const { error } = await supabase
      .from('journal_entries')
      .delete()
      .eq('id', entryId);

    if (error) throw new Error(error.message);
  };

  const getSignedUrl = async (bucket: string, path: string): Promise<string | null> => {
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(path, 3600); // 1 hour expiry

    if (error) {
      console.error('Error getting signed URL:', error);
      return null;
    }
    
    return data.signedUrl;
  };

  return {
    transcribeAudio,
    enhanceText,
    expandText,
    generateTitle,
    detectMood,
    translateText,
    generateVoice,
    generateSoulReflection,
    uploadPhoto,
    saveEntry,
    saveEntryMedia,
    getEntries,
    getEntryMedia,
    getEntryById,
    deleteEntry,
    getSignedUrl,
  };
};
