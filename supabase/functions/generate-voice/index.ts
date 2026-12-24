import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

async function requireUser(req: Request) {
  const authHeader = req.headers.get('Authorization');
  const bearerMatch = authHeader?.match(/^Bearer\\s+(\\S+)$/i);
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!bearerMatch || !supabaseUrl || !anonKey) return null;
  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getUser(bearerMatch[1]);
  if (error || !data?.user) return null;
  return data.user;
}

// Gender-based voice IDs for ElevenLabs
const VOICE_IDS = {
  en: {
    male: 'Cz0K1kOv9tD8l0b5Qu53',   // Jon – Canadian English male
    female: 'TgnhEILA8UwUqIMi20rp',   // Jenna – Canadian English female
  },
  fr: {
    male: '6aRkp7Pz4MBOSpUyJCTO',    // Rafiki – French male
    female: 'HuLbOdhRlvQQN8oPP0AJ',   // Claire – French female
  },
};

function pickDefaultVoiceId(language: string, gender: string): string {
  const lang = language?.startsWith('fr') ? 'fr' : 'en';
  const g = gender === 'female' ? 'female' : 'male';
  return VOICE_IDS[lang][g];
}

async function generateWithElevenLabs(text: string, voiceId: string): Promise<Uint8Array> {
  const elevenLabsApiKey = Deno.env.get('ELEVENLABS_API_KEY');
  if (!elevenLabsApiKey) throw new Error('ElevenLabs API key not configured');

  console.log('Generating voice with ElevenLabs, voice ID:', voiceId);

  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
    {
      method: 'POST',
      signal: AbortSignal.timeout(45_000),
      headers: {
        'xi-api-key': elevenLabsApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_flash_v2_5',
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.75,
          style: 0.5,
          use_speaker_boost: true,
        },
      }),
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    console.error('ElevenLabs API error:', response.status, errorText);
    throw new Error('UPSTREAM_TTS_ERROR');
  }

  const audioBuffer = await response.arrayBuffer();
  console.log('ElevenLabs voice generation successful');
  return new Uint8Array(audioBuffer);
}

async function generateWithCartesia(text: string, language: string): Promise<Uint8Array> {
  const cartesiaApiKey = Deno.env.get('CARTESIA_API_KEY');
  if (!cartesiaApiKey) throw new Error('Cartesia API key not configured');

  console.log('Falling back to Cartesia for voice generation...');

  const isFrench = language?.startsWith('fr');

  const response = await fetch('https://api.cartesia.ai/tts/bytes', {
    method: 'POST',
    signal: AbortSignal.timeout(45_000),
    headers: {
      'X-API-Key': cartesiaApiKey,
      'Cartesia-Version': '2024-06-10',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      transcript: text,
      model_id: 'sonic-2',
      voice: {
        mode: 'id',
        id: isFrench
          ? 'a0e99841-438c-4a64-b679-ae501e7d6091'  // French voice
          : '79a125e8-cd45-4c13-8a67-188112f4dd22',  // Canadian English voice
      },
      language: isFrench ? 'fr' : 'en',
      output_format: {
        container: 'mp3',
        bit_rate: 128000,
        sample_rate: 44100,
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Cartesia API error:', response.status, errorText);
    throw new Error('UPSTREAM_TTS_ERROR');
  }

  const audioBuffer = await response.arrayBuffer();
  console.log('Cartesia voice generation successful');
  return new Uint8Array(audioBuffer);
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', Allow: 'POST, OPTIONS' },
    });
  }

  const user = await requireUser(req);
  if (!user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  try {
    const body = await req.json().catch(() => null);
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const entryId = body?.entryId;
    const textType = body?.textType;
    const language = body?.language;
    const gender = body?.gender;
    if (!text || text.length > 5000) {
      return new Response(JSON.stringify({ error: 'Text must contain between 1 and 5000 characters' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (language !== undefined && (typeof language !== 'string' || !/^(en|fr)(-[a-z0-9]+)*$/i.test(language))) {
      return new Response(JSON.stringify({ error: 'Unsupported language' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (gender !== undefined && !['male', 'female'].includes(gender)) {
      return new Response(JSON.stringify({ error: 'Unsupported voice preference' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (entryId !== undefined && (typeof entryId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entryId))) {
      return new Response(JSON.stringify({ error: 'Invalid journal entry ID' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Verify journal ownership before making paid provider requests.
    if (entryId) {
      const supabaseUrl = Deno.env.get('SUPABASE_URL');
      const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!supabaseUrl || !supabaseServiceKey) {
        return new Response(JSON.stringify({ error: 'Service temporarily unavailable' }), {
          status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const ownerClient = createClient(supabaseUrl, supabaseServiceKey);
      const { data: entryRow, error: ownerError } = await ownerClient
        .from('journal_entries').select('id,user_id').eq('id', entryId).maybeSingle();
      if (ownerError) {
        console.error('Journal ownership lookup failed:', ownerError.message);
        return new Response(JSON.stringify({ error: 'Unable to verify journal entry access' }), {
          status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (!entryRow || entryRow.user_id !== user.id) {
        return new Response(JSON.stringify({ error: 'Journal entry not found' }), {
          status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Use a standard AI voice based on language and account preference.
    const effectiveVoiceId = pickDefaultVoiceId(language || 'en', gender || 'male');

    // Generate audio bytes
    let audioBytes: Uint8Array;
    try {
      audioBytes = await generateWithElevenLabs(text, effectiveVoiceId);
    } catch (elevenLabsError) {
      console.warn('ElevenLabs failed, switching to Cartesia fallback:', elevenLabsError);
      audioBytes = await generateWithCartesia(text, language || 'en');
    }

    if (audioBytes.byteLength > 15 * 1024 * 1024) {
      return new Response(JSON.stringify({ error: 'Generated audio exceeds the allowed size' }), {
        status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // If entryId provided, cache to storage and update DB (verify ownership first)
    if (entryId) {
      try {
        const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
        const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
        const supabase = createClient(supabaseUrl, supabaseServiceKey);

        // Ownership check
        const { data: entryRow, error: ownErr } = await supabase
          .from('journal_entries')
          .select('id,user_id')
          .eq('id', entryId)
          .maybeSingle();

        if (ownErr || !entryRow || entryRow.user_id !== user.id) {
          console.warn('Skipping cache: entry not owned by caller');
        } else {

        const suffix = textType === 'reflection' ? '_reflection' : '';
        const storagePath = `${user.id}/voice-cache/${entryId}${suffix}.mp3`;

        const { error: uploadError } = await supabase.storage
          .from('journal-audio')
          .upload(storagePath, audioBytes, {
            contentType: 'audio/mpeg',
            upsert: true,
          });

        if (uploadError) {
          console.error('Storage upload error:', uploadError);
        } else {
          const updateField = textType === 'reflection' 
            ? { reflection_audio_url: storagePath }
            : { audio_url: storagePath };
          
          await supabase
            .from('journal_entries')
            .update(updateField)
            .eq('id', entryId);
          console.log('Audio cached to storage:', storagePath);
        }
        }
      } catch (cacheError) {
        console.error('Caching error (non-fatal):', cacheError);
      }
    }

    const { encode: base64Encode } = await import("https://deno.land/std@0.168.0/encoding/base64.ts");
    const base64Buffer = new Uint8Array(audioBytes).buffer;
    const base64Audio = base64Encode(base64Buffer);

    return new Response(
      JSON.stringify({ audioContent: base64Audio }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error in generate-voice function:', error);
    return new Response(
      JSON.stringify({ error: 'Voice generation temporarily unavailable' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
