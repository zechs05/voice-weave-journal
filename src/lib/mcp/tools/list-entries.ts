import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "list_entries",
  title: "List journal entries",
  description:
    "List the signed-in user's journal entries, most recent first. Optionally filter by mood or a date range.",
  inputSchema: {
    limit: z.number().int().min(1).max(50).optional().describe("Maximum entries to return (default 10)."),
    mood: z.enum(["happy", "good", "fine", "sad", "unhappy"]).optional().describe("Filter by mood, e.g. happy, good, fine, sad, unhappy."),
    since: z.string().datetime().optional().describe("ISO date/time; only entries created after this."),
    until: z.string().datetime().optional().describe("ISO date/time; only entries created before this."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ limit, mood, since, until }, ctx) => {
    if (!ctx.isAuthenticated()) {
      return { content: [{ type: "text", text: "Not authenticated" }], isError: true };
    }
    const supabase = supabaseForUser(ctx);
    let query = supabase
      .from("journal_entries")
      .select("id, title, mood, mood_score, created_at, detected_language, enhanced_text, original_transcription")
      .order("created_at", { ascending: false })
      .limit(limit ?? 10);
    if (mood) query = query.eq("mood", mood);
    if (since) query = query.gte("created_at", since);
    if (until) query = query.lte("created_at", until);

    const { data, error } = await query;
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };

    const entries = (data ?? []).map((e) => ({
      id: e.id,
      title: e.title,
      mood: e.mood,
      mood_score: e.mood_score,
      created_at: e.created_at,
      language: e.detected_language,
      preview: (e.enhanced_text ?? e.original_transcription ?? "").slice(0, 300),
    }));

    return {
      content: [{ type: "text", text: JSON.stringify(entries, null, 2) }],
      structuredContent: { entries },
    };
  },
});
