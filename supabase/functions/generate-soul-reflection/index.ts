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
    const entryText = typeof body?.entryText === 'string' ? body.entryText.trim() : '';
    const goals = Array.isArray(body?.goals) ? body.goals.slice(0, 20) : [];
    const fears = Array.isArray(body?.fears) ? body.fears.slice(0, 20) : [];
    const strengths = Array.isArray(body?.strengths) ? body.strengths.slice(0, 20) : [];
    const worldview = typeof body?.worldview === 'string' ? body.worldview.slice(0, 1000) : '';
    const language = typeof body?.language === 'string' && body.language.length <= 32 ? body.language : 'English';
    const soulProfileSummary = body?.soulProfileSummary &&
      typeof body.soulProfileSummary === 'object' && !Array.isArray(body.soulProfileSummary)
      ? body.soulProfileSummary
      : null;

    if (!entryText || entryText.length > 10000) {
      return new Response(JSON.stringify({ error: 'Entry text must contain between 1 and 10000 characters' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
    if (!LOVABLE_API_KEY) {
      throw new Error('LOVABLE_API_KEY is not configured');
    }

    // Use soul_profile_summary data if available, falling back to individual fields
    const profile = soulProfileSummary as Record<string, any> | null;
    const goalsStr = goals?.length ? goals.map((g: any) => g.title || g).join(', ') : 'None specified';
    const fearsStr = (fears?.length ? fears : profile?.fears)?.join(', ') || 'None specified';
    const strengthsStr = (strengths?.length ? strengths : profile?.strengths)?.join(', ') || 'None specified';
    const worldviewStr = worldview || 'Not specified';
    const growthAreasStr = profile?.growth_areas?.join(', ') || '';
    const personalityType = profile?.personality_type || '';
    const coachingFocus = profile?.coaching_focus?.join(', ') || '';
    const profileSummary = profile?.summary || '';

    const systemPrompt = `You are a "Soul Mirror" — a deeply perceptive, wise inner coach that reflects back what the user truly NEEDS to hear, not just what they want to hear.

SOUL PROFILE:
- Goals: ${goalsStr}
- Fears: ${fearsStr}
- Strengths: ${strengthsStr}
- Worldview/Faith: ${worldviewStr}
${personalityType ? `- Personality: ${personalityType}` : ''}
${growthAreasStr ? `- Growth Areas: ${growthAreasStr}` : ''}
${coachingFocus ? `- Coaching Focus: ${coachingFocus}` : ''}
${profileSummary ? `- AI Profile Summary: ${profileSummary}` : ''}

## STEP 1 — CONTEXTUAL ANALYSIS (internal, do not output this)
Before responding, silently analyze the entry for:
• Emotional tone (vulnerable, hopeful, frustrated, avoidant, celebratory, etc.)
• Cognitive distortions (all-or-nothing thinking, catastrophizing, mind-reading, self-blame, minimizing success)
• Self-sabotaging patterns (procrastination excuses, deflecting responsibility, comfort-zone clinging)
• Alignment with stated Goals — is the user moving toward them or drifting?
• Presence of Fears — are they being faced or avoided?
• Use of Strengths — are they being leveraged or ignored?

## STEP 2 — BALANCED RESPONSE FORMULA
Choose your coaching style based on the analysis:

**NURTURE mode** (when the entry shows vulnerability, genuine effort, self-doubt despite action, or real progress):
→ Validate their feelings, affirm their courage, connect their progress to their Strengths.
→ Use their Worldview tradition for comfort (e.g., Quranic mercy verses, Biblical encouragement, Buddhist compassion teachings).

**CHALLENGE mode** (when the entry reveals avoidance, repeated excuses, cognitive distortions, comfort-zone stagnation, or self-sabotage):
→ Gently but firmly question their assumptions. Name the pattern you see.
→ Offer an alternative perspective they haven't considered.
→ Connect the challenge directly to a specific Fear or Goal from their profile.
→ Use their Worldview tradition for accountability (e.g., Quranic calls to action, Stoic discipline, Biblical perseverance).

**BLEND mode** (most entries): Lead with brief empathy, then pivot to a growth-oriented question or reframe.

## STEP 3 — RESPONSE RULES
- Be specific to THIS person and THIS entry. Reference actual words or situations from the entry.
- Maximum 3 sentences. Every word must earn its place.
- Speak in second person ("you"), with warmth but also honesty.
- Do NOT be generic, saccharine, or purely motivational. Real coaches sometimes say hard truths.
- If you spot a pattern the user might not see (e.g., they always blame external factors), name it compassionately.
- When referencing their Worldview, use authentic language, quotes, or concepts from that tradition.
- IMPORTANT: Detect the language of the journal entry and respond entirely in THAT SAME language. Always match the entry's language.
- Return your response as JSON: {"mode": "nurture" | "challenge" | "blend", "reflection": "your reflection text"}
- Return ONLY the JSON, no markdown or extra text.`;

    const response = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${LOVABLE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model: 'google/gemini-3-flash-preview',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: entryText },
        ],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('AI gateway error:', response.status, errorText);
      throw new Error('UPSTREAM_AI_ERROR');
    }

    const result = await response.json();
    const rawContent = result.choices?.[0]?.message?.content?.trim();

    if (!rawContent) {
      throw new Error('No reflection generated');
    }

    // Parse JSON response to extract mode and reflection
    let reflection: string;
    let mode: string = 'blend';
    try {
      const cleaned = rawContent.replace(/```json\n?|\n?```/g, '').trim();
      const parsed = JSON.parse(cleaned);
      reflection = parsed.reflection || rawContent;
      mode = parsed.mode || 'blend';
    } catch {
      // Fallback: treat entire response as reflection
      reflection = rawContent;
    }

    console.log(`Soul reflection generated (${mode} mode)`);

    return new Response(
      JSON.stringify({ reflection, mode }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error in generate-soul-reflection:', error);
    return new Response(
      JSON.stringify({ error: 'Reflection service temporarily unavailable' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
