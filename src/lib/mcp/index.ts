import { auth, defineMcp } from "@lovable.dev/mcp-js";
import listEntriesTool from "./tools/list-entries";
import getEntryTool from "./tools/get-entry";
import createEntryTool from "./tools/create-entry";
import searchEntriesTool from "./tools/search-entries";
import moodSummaryTool from "./tools/mood-summary";

const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";

export default defineMcp({
  name: "soul-journal",
  title: "Soul Journal",
  version: "0.1.0",
  instructions:
    "Tools for Soul Journal, a private voice journal. Use `list_entries` and `search_entries` to find the signed-in user's entries, `get_entry` to read one in full, `create_entry` to add a new text entry, and `mood_summary` for recent mood trends. All tools act only on the signed-in user's own data.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [listEntriesTool, getEntryTool, createEntryTool, searchEntriesTool, moodSummaryTool],
});
