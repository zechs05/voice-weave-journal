import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "search_entries",
  title: "Search journal entries",
  description: "Full-text style search over the signed-in user's journal entry titles and text.",
  inputSchema: {
    query: z.string().trim().min(1).max(200).describe("Text to search for."),
    limit: z.number().int().min(1).max(50).optional().describe("Maximum results (default 10)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ query, limit }, ctx) => {
    if (!ctx.isAuthenticated()) {
      return { content: [{ type: "text", text: "Not authenticated" }], isError: true };
    }
    const supabase = supabaseForUser(ctx);
    const safe = query.replace(/[%,()]/g, " ").trim();
    const pattern = `%${safe}%`;
    const { data, error } = await supabase
      .from("journal_entries")
      .select("id, title, mood, created_at, enhanced_text, original_transcription")
      .or(
        `title.ilike.${pattern},enhanced_text.ilike.${pattern},original_transcription.ilike.${pattern}`,
      )
      .order("created_at", { ascending: false })
      .limit(limit ?? 10);

    if (error) return { content: [{ type: "text", text: error.message }], isError: true };

    const results = (data ?? []).map((e) => ({
      id: e.id,
      title: e.title,
      mood: e.mood,
      created_at: e.created_at,
      preview: (e.enhanced_text ?? e.original_transcription ?? "").slice(0, 300),
    }));

    return {
      content: [{ type: "text", text: JSON.stringify(results, null, 2) }],
      structuredContent: { results },
    };
  },
});
