import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "get_entry",
  title: "Get journal entry",
  description: "Fetch one full journal entry belonging to the signed-in user, including its soul reflection.",
  inputSchema: { id: z.string().uuid().describe("Journal entry id.") },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ id }, ctx) => {
    if (!ctx.isAuthenticated()) {
      return { content: [{ type: "text", text: "Not authenticated" }], isError: true };
    }
    const supabase = supabaseForUser(ctx);
    const { data, error } = await supabase
      .from("journal_entries")
      .select(
        "id, title, mood, mood_score, created_at, updated_at, detected_language, playback_language, enhanced_text, original_transcription, soul_reflection, duration_seconds",
      )
      .eq("id", id)
      .maybeSingle();

    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    if (!data) return { content: [{ type: "text", text: "Entry not found" }], isError: true };

    return {
      content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      structuredContent: { entry: data },
    };
  },
});
