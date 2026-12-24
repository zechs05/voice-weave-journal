import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "create_entry",
  title: "Create journal entry",
  description: "Create a new text journal entry for the signed-in user.",
  inputSchema: {
    text: z.string().trim().min(1).max(10000).describe("The journal entry body text."),
    title: z.string().trim().min(1).max(200).optional().describe("Optional title for the entry."),
    mood: z
      .enum(["happy", "good", "fine", "sad", "unhappy"])
      .optional()
      .describe("Optional mood for the entry."),
    language: z.string().max(32).optional().describe("Optional language code of the text, e.g. en, ar, fr."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ text, title, mood, language }, ctx) => {
    if (!ctx.isAuthenticated()) {
      return { content: [{ type: "text", text: "Not authenticated" }], isError: true };
    }
    const supabase = supabaseForUser(ctx);
    const { data, error } = await supabase
      .from("journal_entries")
      .insert({
        user_id: ctx.getUserId(),
        title: title ?? null,
        enhanced_text: text,
        original_transcription: text,
        mood: mood ?? null,
        detected_language: language ?? null,
      })
      .select("id, title, mood, created_at")
      .single();

    if (error) return { content: [{ type: "text", text: error.message }], isError: true };

    return {
      content: [{ type: "text", text: `Created entry ${data.id}` }],
      structuredContent: { entry: data },
    };
  },
});
