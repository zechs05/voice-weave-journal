import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type ExportConfig = {
  cover?: string;
  font?: string;
  background?: string;
  layout?: string;
  watermark?: boolean;
  userName?: string;
  yearRange?: string;
  avatarUrl?: string | null;
  showAvatar?: boolean;
  photoSize?: string;
  fontSize?: string;
  startDate?: string;
  endDate?: string;
};

const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);

const fonts: Record<string, { family: string; href: string }> = {
  modern: { family: "'Inter', 'Quicksand', sans-serif", href: "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Quicksand:wght@400;500;600&display=swap" },
  classic: { family: "'Playfair Display', 'EB Garamond', Georgia, serif", href: "https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500&family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500&display=swap" },
  handwritten: { family: "'Dancing Script', cursive", href: "https://fonts.googleapis.com/css2?family=Dancing+Script:wght@400;500;600;700&display=swap" },
  phitradesign: { family: "'Caveat', cursive", href: "https://fonts.googleapis.com/css2?family=Caveat:wght@400;500;600;700&display=swap" },
  "shadows-into-light": { family: "'Shadows Into Light', cursive", href: "https://fonts.googleapis.com/css2?family=Shadows+Into+Light&display=swap" },
  agata: { family: "'Sacramento', cursive", href: "https://fonts.googleapis.com/css2?family=Sacramento&display=swap" },
  alanis: { family: "'Kalam', cursive", href: "https://fonts.googleapis.com/css2?family=Kalam:wght@300;400;700&display=swap" },
  "honey-script": { family: "'Alex Brush', cursive", href: "https://fonts.googleapis.com/css2?family=Alex+Brush&display=swap" },
  "euphoria-script": { family: "'Euphoria Script', cursive", href: "https://fonts.googleapis.com/css2?family=Euphoria+Script&display=swap" },
  scriptina: { family: "'Great Vibes', cursive", href: "https://fonts.googleapis.com/css2?family=Great+Vibes&display=swap" },
  "anke-calligraphic": { family: "'Tangerine', cursive", href: "https://fonts.googleapis.com/css2?family=Tangerine:wght@400;700&display=swap" },
  gravity: { family: "'Patrick Hand', cursive", href: "https://fonts.googleapis.com/css2?family=Patrick+Hand&display=swap" },
  "quilline-script": { family: "'Petit Formal Script', cursive", href: "https://fonts.googleapis.com/css2?family=Petit+Formal+Script&display=swap" },
  farewell: { family: "'Satisfy', cursive", href: "https://fonts.googleapis.com/css2?family=Satisfy&display=swap" },
  arizonia: { family: "'Arizonia', cursive", href: "https://fonts.googleapis.com/css2?family=Arizonia&display=swap" },
};

const covers: Record<string, { background: string; color: string }> = {
  nebula: { background: "linear-gradient(135deg,#7c3aed 0%,#db2777 50%,#6366f1 100%)", color: "#fff" },
  minimalist: { background: "linear-gradient(180deg,#fafaf9 0%,#f5f5f4 100%)", color: "#292524" },
  botanical: { background: "linear-gradient(135deg,#ecfccb 0%,#d9f99d 30%,#fce7f3 100%)", color: "#44403c" },
  midnight: { background: "linear-gradient(180deg,#0f172a 0%,#1e1b4b 50%,#312e81 100%)", color: "#fff" },
  sunrise: { background: "linear-gradient(135deg,#fbbf24 0%,#f97316 50%,#ef4444 100%)", color: "#fff" },
};

const fontSizes: Record<string, number> = { small: 18, medium: 25, large: 30 };
const valid = (value: string | undefined, values: string[], fallback: string) =>
  value && values.includes(value) ? value : fallback;

const renderDocument = (config: ExportConfig, entries: any[]) => {
  const cover = covers[valid(config.cover, Object.keys(covers), "nebula")]!;
  const font = fonts[valid(config.font, Object.keys(fonts), "classic")]!;
  const background = valid(config.background, ["blank", "lined", "dotted"], "blank");
  const layout = valid(config.layout, ["one-per-page", "continuous", "magazine", "photo-forward"], "one-per-page");
  const bodySize = fontSizes[valid(config.fontSize, Object.keys(fontSizes), "medium")]!;
  const ruled = background === "lined"
    ? "repeating-linear-gradient(to bottom, transparent 0, transparent 27px, rgba(147,197,253,.28) 27px, rgba(147,197,253,.28) 28px)"
    : background === "dotted"
      ? "radial-gradient(circle, rgba(120,120,120,.2) 1px, transparent 1px)"
      : "none";
  const title = escapeHtml(config.userName || "My Soul Journal");
  const year = escapeHtml(config.yearRange || String(new Date().getFullYear()));
  const avatar = config.showAvatar && config.avatarUrl
    ? `<img class="avatar" src="${escapeHtml(config.avatarUrl)}" />`
    : "";
  const coverHTML = `<section class="cover"><div class="cover-content">${avatar}<div class="cover-subtitle">The Soul Journal of</div><h1>${title}</h1><div class="cover-year">${year}</div></div></section>`;

  const entryHTML = entries.map((entry, index) => {
    const text = escapeHtml(entry.enhanced_text || entry.original_transcription || "No content").replace(/\r?\n/g, "<br>");
    const heading = escapeHtml(entry.title || "Untitled Entry");
    const date = escapeHtml(new Date(entry.created_at).toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" }));
    const mood = entry.mood ? ` · ${escapeHtml(entry.mood)}` : "";
    const photos = (entry.photoUrls || []).slice(0, 5).map((url: string) =>
      `<img class="entry-photo" src="${escapeHtml(url)}" />`).join("");
    const reflection = entry.soul_reflection
      ? `<aside class="reflection"><strong>Message from Your Soul</strong><p>${escapeHtml(entry.soul_reflection)}</p></aside>`
      : "";
    const photoMarkup = photos ? `<div class="photos">${photos}</div>` : "";
    const layoutClass = layout === "magazine" ? " magazine" : layout === "continuous" ? " continuous" : "";
    const photoForward = layout === "photo-forward" && entry.photoUrls?.[0]
      ? `<img class="hero" src="${escapeHtml(entry.photoUrls[0])}" />` : "";
    const content = layout === "photo-forward" && photoMarkup
      ? (entry.photoUrls || []).slice(1, 5).map((url: string) => `<img class="entry-photo" src="${escapeHtml(url)}" />`).join("")
      : photoMarkup;
    return `<section class="entry${layoutClass}" style="${layout === "continuous" ? "break-inside:avoid;margin-bottom:28px;" : ""}">${photoForward}<header><h2>${heading}</h2><div class="meta">${date}${mood}</div></header>${content}<div class="body-text">${text}</div>${reflection}${config.watermark ? '<span class="watermark">✦</span>' : ""}</section>`;
  }).join(layout === "continuous" ? '<div class="entry-divider"></div>' : "");

  const back = '<section class="back-cover"><p>"Every page is a piece of your soul."</p><span></span><small>Soul Journal</small></section>';
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${font.href}"><style>
    @page{size:A5;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;font-family:${font.family};color:#1f2937}
    .cover,.back-cover{width:148mm;height:210mm;display:flex;align-items:center;justify-content:center;page-break-after:always;text-align:center;background:${cover.background};color:${cover.color};padding:18mm}
    .cover-content{width:100%}.avatar{width:24mm;height:24mm;border-radius:50%;object-fit:cover;margin:0 auto 12mm;display:block;border:1px solid rgba(255,255,255,.35)}
    .cover-subtitle{font-size:25px;letter-spacing:.18em;opacity:.85}.cover h1{font-size:25px;line-height:1.2;margin:12mm 0;font-weight:700;overflow-wrap:anywhere}.cover-year{font-size:25px;letter-spacing:.18em;opacity:.75}
    .entry{position:relative;width:148mm;min-height:210mm;padding:16mm 13mm 16mm 16mm;page-break-after:always;background-color:#fff;background-image:${ruled};background-size:${background === "dotted" ? "12px 12px" : "auto"}}.entry.continuous{min-height:0;page-break-after:auto;break-inside:avoid;}
    .entry header h2{font-size:25px;margin:0 0 3mm;color:#111827}.meta{font-size:12px;color:#9ca3af;margin-bottom:6mm;font-style:italic}
    .body-text{font-size:${bodySize}px;line-height:28px;padding:4px 0;color:#374151;overflow-wrap:anywhere;white-space:normal}
    .photos{display:flex;flex-wrap:wrap;gap:3mm;margin:4mm 0}.entry-photo{width:46%;max-height:55mm;object-fit:cover;border-radius:2mm}.hero{width:100%;height:82mm;object-fit:cover;margin:-16mm -13mm 8mm;width:calc(100% + 29mm)}
    .reflection{margin-top:7mm;padding:4mm;background:#f8f5ff;border-radius:3mm;color:#6d28d9}.reflection p{font-size:${bodySize}px;line-height:1.5;color:#4b5563}
    .watermark{position:absolute;right:10mm;bottom:8mm;opacity:.08}.magazine .body-text{column-count:2;column-gap:6mm}
    .entry-divider{height:1px;background:#e5e7eb;margin:6mm 0}.back-cover{background:#f5f5f4;color:#78716c;flex-direction:column;page-break-before:always;page-break-after:auto}.back-cover p{font-size:18px;font-style:italic}.back-cover span{width:15mm;height:1px;background:#d6d3d1;margin:8mm}.back-cover small{font-size:10px;letter-spacing:.12em}
  </style></head><body>${coverHTML}${entryHTML}${back}</body></html>`;
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    const token = authHeader?.replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey) throw new Error("Supabase server environment is incomplete");

    const authClient = createClient(supabaseUrl, anonKey);
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    const user = authData.user;

    const config = await req.json() as ExportConfig;
    if (config.startDate && Number.isNaN(Date.parse(config.startDate))) throw new Error("Invalid start date");
    if (config.endDate && Number.isNaN(Date.parse(config.endDate))) throw new Error("Invalid end date");

    const browserlessUrl = Deno.env.get("BROWSERLESS_URL");
    const browserlessToken = Deno.env.get("BROWSERLESS_TOKEN");
    if (!browserlessUrl || !browserlessToken) {
      throw new Error("PDF rendering is not configured. Set BROWSERLESS_URL and BROWSERLESS_TOKEN.");
    }

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: activeSubscription, error: subscriptionError } = await admin
      .from("subscriptions")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();
    if (subscriptionError) throw subscriptionError;
    if (!activeSubscription) {
      return Response.json({ error: "An active Premium subscription is required to export a Soul Book." }, {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    let query = admin.from("journal_entries").select("*").eq("user_id", user.id).order("created_at", { ascending: true });
    if (config.startDate) query = query.gte("created_at", new Date(config.startDate).toISOString());
    if (config.endDate) query = query.lte("created_at", new Date(config.endDate + "T23:59:59.999").toISOString());
    const { data: entries, error: entriesError } = await query.limit(200);
    if (entriesError) throw entriesError;
    if (!entries?.length) return Response.json({ error: "No journal entries found for this date range." }, { status: 404, headers: corsHeaders });

    const { data: media, error: mediaError } = await admin.from("entry_media")
      .select("entry_id,storage_path").in("entry_id", entries.map((entry: any) => entry.id)).eq("media_type", "photo");
    if (mediaError) throw mediaError;

    const photoMap: Record<string, string[]> = {};
    for (const item of media || []) {
      const { data: signed, error } = await admin.storage.from("journal-photos").createSignedUrl(item.storage_path, 3600);
      if (!error && signed?.signedUrl) (photoMap[item.entry_id] ||= []).push(signed.signedUrl);
    }
    const entriesWithPhotos = entries.map((entry: any) => ({ ...entry, photoUrls: photoMap[entry.id] || [] }));
    const { data: profile } = await admin.from("profiles").select("display_name,avatar_url").eq("id", user.id).maybeSingle();
    const finalConfig = {
      ...config,
      userName: config.userName || profile?.display_name || user.email || "My Soul Journal",
      avatarUrl: config.avatarUrl || profile?.avatar_url || null,
    };
    const html = renderDocument(finalConfig, entriesWithPhotos);

    const renderUrl = new URL(browserlessUrl);
    renderUrl.searchParams.set("token", browserlessToken);
    const pdfResponse = await fetch(renderUrl.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cache-Control": "no-cache" },
      body: JSON.stringify({
        html,
        options: {
          format: "A5",
          printBackground: true,
          preferCSSPageSize: true,
          margin: { top: "0", right: "0", bottom: "0", left: "0" },
        },
        waitForTimeout: 1000,
      }),
    });
    if (!pdfResponse.ok) {
      console.error("PDF renderer failed:", pdfResponse.status, await pdfResponse.text());
      throw new Error("The cloud PDF renderer failed to compile the journal.");
    }
    const pdfBytes = new Uint8Array(await pdfResponse.arrayBuffer());
    if (pdfBytes.length < 100 || pdfBytes[0] !== 0x25 || pdfBytes[1] !== 0x50) {
      throw new Error("The cloud renderer returned an invalid PDF.");
    }

    const filePath = `${user.id}/soul-journal-${crypto.randomUUID()}.pdf`;
    const { error: uploadError } = await admin.storage.from("generated-books").upload(filePath, pdfBytes, {
      contentType: "application/pdf", upsert: false,
    });
    if (uploadError) throw uploadError;
    const { data: download, error: urlError } = await admin.storage.from("generated-books").createSignedUrl(filePath, 60 * 60 * 24 * 7, { download: filePath.split("/").pop() });
    if (urlError || !download?.signedUrl) throw urlError || new Error("Could not create the download URL.");

    return Response.json({ downloadUrl: download.signedUrl, fileName: filePath.split("/").pop(), entryCount: entries.length }, { headers: corsHeaders });
  } catch (error) {
    console.error("generate-book-pdf failed:", error);
    const message = error instanceof Error ? error.message : "PDF generation failed";
    return Response.json({ error: message }, { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
