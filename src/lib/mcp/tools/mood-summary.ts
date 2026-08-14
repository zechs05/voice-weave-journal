import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "mood_summary",
  title: "Mood summary",
  description:
    "Summarize the signed-in user's mood distribution and entry count over a recent window of days.",
  inputSchema: {
    days: z.number().int().min(1).max(365).optional().describe("Window size in days (default 7)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ days }, ctx) => {
    if (!ctx.isAuthenticated()) {
      return { content: [{ type: "text", text: "Not authenticated" }], isError: true };
    }
    const window = days ?? 7;
    const since = new Date(Date.now() - window * 24 * 60 * 60 * 1000).toISOString();
    const supabase = supabaseForUser(ctx);
    const { data, error } = await supabase
      .from("journal_entries")
      .select("mood, mood_score, created_at")
      .gte("created_at", since);

    if (error) return { content: [{ type: "text", text: error.message }], isError: true };

    const distribution: Record<string, number> = {};
    let scoreSum = 0;
    let scored = 0;
    for (const entry of data ?? []) {
      const mood = entry.mood ?? "unspecified";
      distribution[mood] = (distribution[mood] ?? 0) + 1;
      if (typeof entry.mood_score === "number") {
        scoreSum += entry.mood_score;
        scored += 1;
      }
    }
    const summary = {
      days: window,
      total_entries: data?.length ?? 0,
      distribution,
      average_mood_score: scored ? Number((scoreSum / scored).toFixed(2)) : null,
    };

    return {
      content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
      structuredContent: summary,
    };
  },
});
