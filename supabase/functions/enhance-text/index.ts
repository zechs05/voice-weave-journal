import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getOpenRouterSettings } from "../_shared/openrouter.ts";



const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

async function requireUser(req: Request) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
  const { data, error } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
  if (error || !data?.user) return null;
  return data.user;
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
    const { text, tone = 'natural', customPrompt, language = 'English', styleSamples = [] } = body ?? {};
    const allowedTones = new Set(['formal', 'casual', 'natural', 'humorous', 'expand', 'title', 'mood-detect']);

    if (typeof text !== 'string' || !text.trim()) {
      return new Response(JSON.stringify({ error: 'Text is required.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (text.length > 20000) {
      return new Response(JSON.stringify({ error: 'Text exceeds the 20,000 character limit.' }), {
        status: 413,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (typeof tone !== 'string' || !allowedTones.has(tone)) {
      return new Response(JSON.stringify({ error: 'Unsupported enhancement tone.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (customPrompt !== undefined && (typeof customPrompt !== 'string' || customPrompt.length > 2000)) {
      return new Response(JSON.stringify({ error: 'Invalid custom prompt.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (typeof language !== 'string' || language.length > 64) {
      return new Response(JSON.stringify({ error: 'Invalid output language.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!Array.isArray(styleSamples) || styleSamples.length > 3 ||
      styleSamples.some((sample: unknown) => typeof sample !== 'string' || sample.length > 400)) {
      return new Response(JSON.stringify({ error: 'Invalid writing style samples.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log('Enhancing text with tone:', tone, 'styleSamples:', styleSamples.length);

    let systemPrompt: string;
    let userMessage: string;

    // Style fingerprint from user's recent entries (mirror voice without copying)
    const styleBlock = styleSamples.length > 0
      ? `\n\nThe writer's natural voice samples (mirror their rhythm, vocabulary, sentence length, and tone — do NOT copy phrases verbatim):\n---\n${styleSamples.slice(0, 3).map((s: string, i: number) => `Sample ${i + 1}: ${String(s).substring(0, 400)}`).join('\n\n')}\n---`
      : '';

    if (customPrompt) {
      systemPrompt = 'You are a helpful assistant that follows instructions precisely.';
      userMessage = `${customPrompt}\n\n${text}`;
    } else if (tone === 'expand') {
      systemPrompt = `You are a journaling companion who expands short notes or bullet points into a flowing, first-person journal paragraph in ${language}.
Rules:
1. Keep the writer's voice — do not invent facts or feelings beyond what's hinted at.
2. Turn bullets/fragments into 2–4 connected sentences per bullet, naturally.
3. Maintain authenticity; never sound generic or coachy.
4. Output plain prose only (no bullets, no headings).${styleBlock}`;
      userMessage = `Expand these notes into a journal paragraph:\n\n${text}`;
    } else {
      systemPrompt = `You are a skilled editor that enhances journal entries while mirroring the writer's authentic voice.
Your task:
1. Fix grammar and spelling errors
2. Improve clarity and flow
3. Preserve the writer's personal voice, cadence, and word choices
4. Keep tone ${tone} (options: formal, casual, natural, humorous)
5. Add paragraph breaks for readability
6. Do NOT add content that wasn't in the original
Output language: ${language}.${styleBlock}`;
      userMessage = `Please enhance this journal entry:\n\n${text}`;
    }

    const aiSettings = await getOpenRouterSettings();
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${aiSettings.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: aiSettings.textModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage }
        ],
        max_tokens: customPrompt ? 50 : 2000,
        temperature: customPrompt ? 0.8 : 0.7,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('OpenRouter API error:', response.status, errorText);
      throw new Error('UPSTREAM_AI_ERROR');
    }

    const data = await response.json();
    const enhancedText = data.choices[0].message.content;

    console.log('Text enhancement successful');

    return new Response(
      JSON.stringify({ enhancedText }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error in enhance-text function:', error);
    return new Response(
      JSON.stringify({ error: 'Service temporarily unavailable' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
