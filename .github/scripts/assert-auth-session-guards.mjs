import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("src/contexts/AuthContext.tsx", "utf8");

assert.match(source, /authGenerationRef\s*=\s*useRef\(0\)/, "auth generation token must be present");
assert.match(source, /receivedAuthEvent\s*\|\|\s*authGenerationRef\.current\s*!==\s*initialGeneration/, "late initial session results must be ignored");
assert.match(source, /disposed\s*\|\|\s*generation\s*!==\s*authGenerationRef\.current/, "stale async work must not update auth state");
assert.match(source, /currentSession\?\.user\.id\s*!==\s*expectedUserId/, "timezone sync must verify the active user");
assert.match(source, /if\s*\(pendingTimer\)\s*clearTimeout\(pendingTimer\)/, "pending auth work must be cancelled on unmount");

const staleGuard = source.indexOf("if (disposed || generation !== authGenerationRef.current) return;");
const adminCommit = source.indexOf("setIsAdmin(admin);");
assert.ok(staleGuard >= 0 && adminCommit > staleGuard, "admin state must only commit after the generation guard");

console.log("PASS: auth session transition guards are present.");
