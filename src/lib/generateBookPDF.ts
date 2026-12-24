import type { jsPDF } from "jspdf";
import { type CoverTemplate } from "@/components/book-builder/CoverTemplates";
import { type BookFont, getFontConfig } from "@/components/book-builder/FontSelector";
import { type PageBackground, type EntryLayout } from "@/components/book-builder/PageStyleSelector";
import { format } from "date-fns";
import { escapeHtml } from "@/lib/escapeHtml";
import { smartTitleCase } from "@/lib/smartTitleCase";

// Escape user-supplied text, then convert newlines to <br>. Order matters:
// escape first so any '<' the user typed becomes '&lt;' before we inject our own <br> tags.
const escMultiline = (s: string) => escapeHtml(s).replace(/\n/g, "<br>");

export type PhotoSize = "small" | "medium" | "large";
export type FontSize = "small" | "medium" | "large";

interface BookConfig {
  cover: CoverTemplate;
  font: BookFont;
  background: PageBackground;
  layout: EntryLayout;
  watermark: boolean;
  userName: string;
  yearRange: string;
  avatarUrl: string | null;
  showAvatar: boolean;
  photoSize?: PhotoSize;
  fontSize?: FontSize;
}

interface JournalEntry {
  title: string | null;
  enhanced_text: string | null;
  original_transcription: string | null;
  mood: string | null;
  created_at: string;
  photoUrls?: string[];
  soul_reflection?: string | null;
}

const coverGradients: Record<CoverTemplate, string> = {
  nebula: "linear-gradient(135deg, #7c3aed 0%, #db2777 50%, #6366f1 100%)",
  minimalist: "linear-gradient(180deg, #fafaf9 0%, #f5f5f4 100%)",
  botanical: "linear-gradient(135deg, #ecfccb 0%, #d9f99d 30%, #fce7f3 100%)",
  midnight: "linear-gradient(180deg, #0f172a 0%, #1e1b4b 50%, #312e81 100%)",
  sunrise: "linear-gradient(135deg, #fbbf24 0%, #f97316 50%, #ef4444 100%)",
};

const coverTextColors: Record<CoverTemplate, string> = {
  nebula: "#ffffff",
  minimalist: "#292524",
  botanical: "#44403c",
  midnight: "#ffffff",
  sunrise: "#ffffff",
};

const RULED_LINE_SPACING_PX = 28;
const RULED_TEXT_VERTICAL_PADDING_PX = 4;

const getPageBackgroundHTML = (bg: PageBackground, w: number, h: number): string => {
  if (bg === "lined") {
    const spacing = RULED_LINE_SPACING_PX;
    let lines = "";
    for (let y = spacing; y < h; y += spacing) {
      lines += `<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="rgba(147,197,253,0.25)" stroke-width="${cssPx(1)}"/>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" style="position:absolute;top:0;left:0;z-index:0;">${lines}</svg>`;
  }
  if (bg === "dotted") {
    const spacing = cssPx(16);
    let dots = "";
    for (let y = spacing; y < h; y += spacing) {
      for (let x = spacing; x < w; x += spacing) {
        dots += `<circle cx="${x}" cy="${y}" r="${cssPx(1.2)}" fill="rgba(120,120,120,0.18)"/>`;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" style="position:absolute;top:0;left:0;z-index:0;">${dots}</svg>`;
  }
  return "";
};

// A5 dimensions in mm.
const PAGE_W_MM = 148;
const PAGE_H_MM = 210;
// The HTML layout uses standard CSS pixels for A5. html2canvas creates a
// four-times larger raster for print quality without changing CSS typography.
const CSS_PX_PER_MM = 96 / 25.4;
// Keep the A5 layout viewport fixed. Reduce raster scale on memory-constrained
// phones to avoid allocating oversized canvases for every page.
const LAYOUT_REFERENCE_SCALE = 4;
const getRenderScale = (): number => {
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const isSmallViewport = window.matchMedia("(max-width: 768px)").matches;
  return isSmallViewport || (typeof deviceMemory === "number" && deviceMemory <= 4) ? 2 : 3;
};
const PAGE_W_PX = Math.round(PAGE_W_MM * CSS_PX_PER_MM);
const PAGE_H_PX = Math.round(PAGE_H_MM * CSS_PX_PER_MM);
const cssPx = (value: number): number => value / LAYOUT_REFERENCE_SCALE;

const getFontSizePx = (size: FontSize): { body: number; title: number; meta: number } => {
  switch (size) {
    case "small": return { body: 12, title: 25, meta: 12 };
    case "large": return { body: 20, title: 25, meta: 12 };
    case "medium":
    default: return { body: 18, title: 25, meta: 12 };
  }
};

const getEntryTypographyStyle = (size: FontSize): string => {
  const fs = getFontSizePx(size);
  return `--entry-title-font-size:${fs.title}px;--entry-meta-font-size:${fs.meta}px !important;--entry-body-font-size:${fs.body}px;`;
};

const getCoverFontSizes = (_size: FontSize): { subtitle: number; title: number; year: number; avatar: number } => {
  return { subtitle: 25, title: 25, year: 25, avatar: 60 };
};

const buildPageHTML = (innerContent: string, fontCSS: string, fontImportUrl: string, bodyFontSize = 18): string => {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<link href="${fontImportUrl}" rel="stylesheet">
<style>
  :root { --print-body-font-size: ${bodyFontSize}px; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { font-size: var(--print-body-font-size) !important; }
  body { width: ${PAGE_W_PX}px; height: ${PAGE_H_PX}px; overflow: hidden; font-family: ${fontCSS}; word-spacing: 0.15em; letter-spacing: 0.01em; }
  .pdf-entry-body, .entry-content, .journal-entry-content, .entry-body { display:block; font-size:var(--print-body-font-size) !important; line-height:${RULED_LINE_SPACING_PX}px !important; padding:${RULED_TEXT_VERTICAL_PADDING_PX}px 0 !important; color:#374151; overflow-wrap:anywhere; }
  .pdf-image-gallery { display:block; clear:both; width:100%; max-width:100%; margin:${cssPx(24)}px 0 ${cssPx(28)}px; break-inside:avoid; page-break-inside:avoid; }
  .pdf-image-grid { display:grid; width:100%; align-items:stretch; justify-content:start; }
  .pdf-image-frame { position:relative; width:100%; aspect-ratio:4 / 3; overflow:hidden; border-radius:${cssPx(15)}px; border:1pt solid #d1d5db; background:#f3f4f6; break-inside:avoid; page-break-inside:avoid; }
  .pdf-image-frame img { position:absolute; inset:0; display:block; width:100%; height:100%; max-width:100%; object-fit:cover; object-position:center; }
  .pdf-hero-image { display:block; width:100%; height:100%; object-fit:cover; object-position:center; }
</style></head><body>${innerContent}</body></html>`;
};

const waitForFonts = async (doc: Document, timeoutMs = 8000): Promise<void> => {
  try {
    await Promise.race([
      doc.fonts.ready,
      new Promise((r) => setTimeout(r, timeoutMs)),
    ]);
    await new Promise((r) => setTimeout(r, 300));
  } catch {
    await new Promise((r) => setTimeout(r, 2000));
  }
};

// Convert an image URL to a base64 data URL to avoid cross-origin issues in html2canvas
const imageToBase64 = async (url: string): Promise<string> => {
  try {
    const response = await fetch(url, { mode: "cors" });
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch (e) {
    console.warn("Failed to convert image to base64:", url, e);
    return url; // fallback to original URL
  }
};

// Pre-process all entries to convert photo URLs to base64
const preloadEntryImages = async (entries: JournalEntry[]): Promise<JournalEntry[]> => {
  return Promise.all(
    entries.map(async (entry) => {
      if (!entry.photoUrls || entry.photoUrls.length === 0) return entry;
      const base64Urls = await Promise.all(
        entry.photoUrls.map((url) => imageToBase64(url))
      );
      return { ...entry, photoUrls: base64Urls };
    })
  );
};

const renderHTMLToCanvas = async (html: string): Promise<HTMLCanvasElement> => {
  const iframe = document.createElement("iframe");
  iframe.style.cssText = `position:fixed;left:-${cssPx(9999)}px;top:0;width:${PAGE_W_PX}px;height:${PAGE_H_PX}px;border:none;opacity:0;`;
  document.body.appendChild(iframe);

  try {
    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!iframeDoc) throw new Error("Cannot access the PDF rendering document");

    iframeDoc.open();
    iframeDoc.write(html);
    iframeDoc.close();

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      iframe.onload = finish;
      window.setTimeout(finish, 3000);
    });
    await waitForFonts(iframeDoc);

    const iframeImages = Array.from(iframeDoc.querySelectorAll("img"));
    if (iframeImages.length > 0) {
      await Promise.all(
        iframeImages.map((img) => new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          img.onload = () => resolve();
          img.onerror = () => resolve();
        }))
      );
      await new Promise((resolve) => window.setTimeout(resolve, 300));
    }

    const { default: html2canvas } = await import("html2canvas");
    return await html2canvas(iframeDoc.body, {
      width: PAGE_W_PX,
      height: PAGE_H_PX,
      scale: getRenderScale(),
      useCORS: true,
      allowTaint: false,
      logging: false,
      backgroundColor: "#ffffff",
    });
  } catch (error) {
    console.error("PDF page rendering failed:", error);
    throw error instanceof Error
      ? new Error(`PDF page rendering failed: ${error.message}`)
      : new Error("PDF page rendering failed due to an unknown browser rendering error");
  } finally {
    iframe.remove();
  }
};

const addCanvasToPDF = (pdf: jsPDF, canvas: HTMLCanvasElement, addNewPage: boolean) => {
  if (addNewPage) pdf.addPage([PAGE_W_MM, PAGE_H_MM]);
  // Use JPEG at high quality for smaller file size while keeping 300 DPI fidelity,
  // and skip jsPDF's downscaling ('SLOW' = no resample) to preserve photo quality.
  const imgData = canvas.toDataURL("image/jpeg", 0.95);
  pdf.addImage(imgData, "JPEG", 0, 0, PAGE_W_MM, PAGE_H_MM, undefined, "SLOW");
};

// ── Image Gallery Engine ──
const buildImageGalleryHTML = (photoUrls: string[], photoSize: PhotoSize, isRTL: boolean): string => {
  if (!photoUrls || photoUrls.length === 0) return "";

  const urls = photoUrls.slice(0, 5);
  const dims = getPhotoDimensions(photoSize);
  const dir = isRTL ? "rtl" : "ltr";
  const gap = cssPx(photoSize === "small" ? 8 : 12);
  const imageHeight = Math.round(dims.h * 1.35);
  const singleImageWidth = Math.min(dims.w * 2.2, PAGE_W_PX - 40);
  const galleryMaxWidth = Math.min(dims.w * 2.8 + gap, PAGE_W_PX - 40);

  // Use a fixed grid with explicit image frames. Each frame reserves its space
  // before the image loads, preserving the surrounding text flow and proportions.
  const columns = urls.length === 1 ? 1 : 2;
  const gridColumns = urls.length === 1
    ? `minmax(0, ${singleImageWidth}px)`
    : "repeat(2, minmax(0, 1fr))";

  const imagesHTML = urls.map((url, index) => {
    const isLastOddImage = urls.length > 2 && urls.length % 2 === 1 && index === urls.length - 1;
    const span = isLastOddImage ? "grid-column:1 / -1;" : "";
    const maxWidth = urls.length === 1 ? `max-width:${singleImageWidth}px;` : "";
    return `
      <div class="pdf-image-frame" style="${maxWidth}${span}">
        <img src="${url}" alt="Journal photograph ${index + 1}" crossorigin="anonymous" />
      </div>`;
  }).join("");

  return `
    <div class="pdf-image-gallery" style="direction:${dir};">
      <div class="pdf-image-grid" style="max-width:${urls.length === 1 ? singleImageWidth : galleryMaxWidth}px;grid-template-columns:${gridColumns};gap:${gap}px;direction:${dir};">
        ${imagesHTML}
      </div>
    </div>`;
};

// ── Soul Reflection HTML ──
const buildSoulReflectionHTML = (reflection: string, fontSize: number): string => {
  if (!reflection) return "";
  return `
    <div style="margin-top:${cssPx(28)}px;padding:${cssPx(16)}px ${cssPx(20)}px;border-radius:${cssPx(14)}px;background:linear-gradient(135deg, rgba(139,92,246,0.08), rgba(236,72,153,0.06));border:${cssPx(1)}px solid rgba(139,92,246,0.15);">
      <div style="display:flex;align-items:center;gap:${cssPx(8)}px;margin-bottom:${cssPx(8)}px;">
        <span style="font-size:14px;">✨</span>
        <span style="font-size:25px !important;font-weight:600;color:#7c3aed;letter-spacing:0.04em;">Message from Your Soul</span>
      </div>
      <p style="font-size:${fontSize}px !important;line-height:1.7;color:#4b5563;font-style:italic;">"${escapeHtml(reflection)}"</p>
    </div>`;
};

// Detect if text is RTL (Arabic, Hebrew, etc.)
const isRTLText = (text: string): boolean => {
  const rtlChars = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
  return rtlChars.test(text);
};

// ── Build cover page HTML ──
const buildCoverHTML = (config: BookConfig, fontCSS: string, fontImportUrl: string): string => {
  const color = coverTextColors[config.cover];
  const gradient = coverGradients[config.cover];
  const isLight = config.cover === "minimalist" || config.cover === "botanical";

  let decorations = "";
  if (config.cover === "nebula") {
    decorations = `
      <div style="position:absolute;top:0;right:0;width:${cssPx(300)}px;height:${cssPx(300)}px;background:rgba(255,255,255,0.08);border-radius:50%;filter:blur(${cssPx(80)}px);"></div>
      <div style="position:absolute;bottom:0;left:0;width:${cssPx(400)}px;height:${cssPx(400)}px;background:rgba(236,72,153,0.15);border-radius:50%;filter:blur(${cssPx(80)}px);"></div>`;
  } else if (config.cover === "midnight") {
    let stars = "";
    for (let i = 0; i < 30; i++) {
      const t = 5 + Math.random() * 90, l = 5 + Math.random() * 90, s = 1 + Math.random() * 3;
      stars += `<div style="position:absolute;top:${t}%;left:${l}%;width:${cssPx(s)}px;height:${cssPx(s)}px;background:rgba(255,255,255,0.4);border-radius:50%;"></div>`;
    }
    decorations = stars;
  } else if (config.cover === "botanical") {
    decorations = `
      <div style="position:absolute;top:${cssPx(40)}px;left:${cssPx(40)}px;font-size:80px;color:rgba(22,163,74,0.15);">❀</div>
      <div style="position:absolute;bottom:${cssPx(40)}px;right:${cssPx(40)}px;font-size:60px;color:rgba(22,163,74,0.15);transform:rotate(45deg);">✿</div>
      <div style="position:absolute;top:25%;right:${cssPx(50)}px;font-size:50px;color:rgba(22,163,74,0.08);">🌿</div>`;
  }

  const avatarHTML = config.showAvatar && config.avatarUrl
    ? `<img src="${config.avatarUrl}" style="width:${cssPx(100)}px;height:${cssPx(100)}px;border-radius:50%;object-fit:cover;border:${cssPx(3)}px solid ${isLight ? '#d6d3d1' : 'rgba(255,255,255,0.3)'};margin-bottom:${cssPx(24)}px;" crossorigin="anonymous" />`
    : "";

  // Cover typography scales with selected font size
  const cfs = getCoverFontSizes(config.fontSize || "medium");
  const avatarSize = config.showAvatar && config.avatarUrl
    ? `<img src="${config.avatarUrl}" style="width:${cfs.avatar}px;height:${cfs.avatar}px;border-radius:50%;object-fit:cover;border:${cssPx(6)}px solid ${isLight ? '#d6d3d1' : 'rgba(255,255,255,0.35)'};margin-bottom:${cssPx(48)}px;" crossorigin="anonymous" />`
    : "";
  const inner = `
    <div style="width:100%;height:100%;background:${gradient};display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative;overflow:hidden;padding:0 ${cssPx(80)}px;">
      ${decorations}
      <div style="position:relative;z-index:2;text-align:center;color:${color};max-width:100%;">
        ${avatarSize}
        <div style="font-size:${cfs.subtitle}px;letter-spacing:0.18em;opacity:0.85;margin-bottom:${cssPx(36)}px;font-weight:500;">The Soul Journal of</div>
        <div style="font-size:${cfs.title}px;font-weight:700;line-height:1.05;${config.cover === 'minimalist' ? 'font-style:italic;' : ''}margin-bottom:${cssPx(40)}px;">${escapeHtml(smartTitleCase(config.userName))}</div>
        <div style="font-size:${cfs.year}px;letter-spacing:0.18em;opacity:0.7;margin-top:${cssPx(24)}px;">${escapeHtml(config.yearRange)}</div>
      </div>
    </div>`;

  return buildPageHTML(inner, fontCSS, fontImportUrl);
};

// ── Build entry page HTML (continuous mode) ──
const buildEntryPageHTML = (
  entries: JournalEntry[],
  config: BookConfig,
  fontCSS: string,
  fontImportUrl: string
): string => {
  const bgSVG = getPageBackgroundHTML(config.background, PAGE_W_PX, PAGE_H_PX);
  const watermarkHTML = config.watermark
    ? `<div style="position:absolute;bottom:${cssPx(30)}px;right:${cssPx(36)}px;font-size:24px;opacity:0.06;font-family:Georgia,serif;z-index:2;">✦</div>`
    : "";
  const fs = getFontSizePx(config.fontSize || "medium");
  const entryTypography = getEntryTypographyStyle(config.fontSize || "medium");

  let entriesHTML = "";
  entries.forEach((entry, idx) => {
    const date = format(new Date(entry.created_at), "EEEE, MMMM d, yyyy");
    const mood = entry.mood ? entry.mood.charAt(0).toUpperCase() + entry.mood.slice(1) : "";
    const content = (entry.enhanced_text || entry.original_transcription || "No content");
    const rtl = isRTLText(content);
    const dirAttr = rtl ? 'direction:rtl;text-align:right;' : '';
    const displayContent = escMultiline(content);
    const moodBadge = mood ? `<span style="display:inline-block;background:#f5f5f5;padding:${cssPx(2)}px ${cssPx(10)}px;border-radius:${cssPx(10)}px;font-size:${fs.meta}px !important;margin-left:${cssPx(10)}px;font-style:normal;">${escapeHtml(mood)}</span>` : "";

    const photoHTML = buildImageGalleryHTML(entry.photoUrls || [], config.photoSize || "medium", rtl);
    const reflectionHTML = buildSoulReflectionHTML(entry.soul_reflection || "", fs.body);

    entriesHTML += `
      <div style="margin-bottom:0;${dirAttr}${entryTypography}">
        <div style="font-size:var(--entry-title-font-size) !important;font-weight:600;color:#0a0a0a;margin-bottom:${cssPx(8)}px;">${escapeHtml(smartTitleCase(entry.title || "Untitled Entry"))}</div>
        <div style="font-size:var(--entry-meta-font-size) !important;color:#9ca3af;margin-bottom:${cssPx(20)}px;font-style:italic;">${escapeHtml(date)}${moodBadge}</div>
        ${photoHTML}
        <p class="pdf-entry-body" style="font-size:${fs.body}px !important;line-height:${RULED_LINE_SPACING_PX}px !important;padding:${RULED_TEXT_VERTICAL_PADDING_PX}px 0 !important;color:#374151;">${displayContent}</p>
        ${reflectionHTML}
      </div>`;
    if (idx < entries.length - 1) {
      entriesHTML += `<div style="height:${cssPx(1)}px;background:#e5e7eb;margin:${cssPx(40)}px 0;"></div>`;
    }
  });

  const inner = `
    <div style="width:100%;height:100%;background-color:white;padding:${cssPx(60)}px ${cssPx(48)}px;position:relative;overflow:hidden;">
      ${bgSVG}
      ${watermarkHTML}
      <div style="position:relative;z-index:1;">
        ${entriesHTML}
      </div>
    </div>`;

  return buildPageHTML(inner, fontCSS, fontImportUrl, fs.body);
};

// ── Build single-entry page HTML ──
const buildSingleEntryHTML = (
  entry: JournalEntry,
  config: BookConfig,
  fontCSS: string,
  fontImportUrl: string
): string => {
  const bgSVG = getPageBackgroundHTML(config.background, PAGE_W_PX, PAGE_H_PX);
  const watermarkHTML = config.watermark
    ? `<div style="position:absolute;bottom:${cssPx(30)}px;right:${cssPx(36)}px;font-size:24px;opacity:0.06;font-family:Georgia,serif;z-index:2;">✦</div>`
    : "";
  const fs = getFontSizePx(config.fontSize || "medium");
  const entryTypography = getEntryTypographyStyle(config.fontSize || "medium");

  const date = format(new Date(entry.created_at), "EEEE, MMMM d, yyyy");
  const mood = entry.mood ? entry.mood.charAt(0).toUpperCase() + entry.mood.slice(1) : "";
  const content = (entry.enhanced_text || entry.original_transcription || "No content");
  const rtl = isRTLText(content);
  const dirAttr = rtl ? 'direction:rtl;text-align:right;' : '';
  const displayContent = escMultiline(content);
  const moodBadge = mood ? `<span style="display:inline-block;background:#f5f5f5;padding:${cssPx(2)}px ${cssPx(10)}px;border-radius:${cssPx(10)}px;font-size:${fs.meta}px !important;margin-left:${cssPx(10)}px;font-style:normal;">${escapeHtml(mood)}</span>` : "";

  const photoHTML = buildImageGalleryHTML(entry.photoUrls || [], config.photoSize || "medium", rtl);
  const reflectionHTML = buildSoulReflectionHTML(entry.soul_reflection || "", fs.body);

  const inner = `
    <div style="width:100%;height:100%;background-color:white;padding:${cssPx(60)}px ${cssPx(48)}px;position:relative;overflow:hidden;${dirAttr}${entryTypography}">
      ${bgSVG}
      ${watermarkHTML}
      <div style="position:relative;z-index:1;">
        <div style="font-size:var(--entry-title-font-size) !important;font-weight:600;color:#0a0a0a;margin-bottom:${cssPx(8)}px;">${escapeHtml(smartTitleCase(entry.title || "Untitled Entry"))}</div>
        <div style="font-size:var(--entry-meta-font-size) !important;color:#9ca3af;margin-bottom:${cssPx(20)}px;font-style:italic;">${escapeHtml(date)}${moodBadge}</div>
        ${photoHTML}
        <div class="pdf-entry-body" style="font-size:${fs.body}px !important;line-height:${RULED_LINE_SPACING_PX}px !important;padding:${RULED_TEXT_VERTICAL_PADDING_PX}px 0 !important;">${displayContent}</div>
        ${reflectionHTML}
      </div>
    </div>`;

  return buildPageHTML(inner, fontCSS, fontImportUrl, fs.body);
};

// ── Magazine layout: drop cap, two-column body ──
const buildMagazineEntryHTML = (
  entry: JournalEntry,
  config: BookConfig,
  fontCSS: string,
  fontImportUrl: string
): string => {
  const bgSVG = getPageBackgroundHTML(config.background, PAGE_W_PX, PAGE_H_PX);
  const watermarkHTML = config.watermark
    ? `<div style="position:absolute;bottom:${cssPx(30)}px;right:${cssPx(36)}px;font-size:24px;opacity:0.06;font-family:Georgia,serif;z-index:2;">✦</div>`
    : "";
  const fs = getFontSizePx(config.fontSize || "medium");
  const entryTypography = getEntryTypographyStyle(config.fontSize || "medium");
  const date = format(new Date(entry.created_at), "EEEE, MMMM d, yyyy");
  const mood = entry.mood ? entry.mood.charAt(0).toUpperCase() + entry.mood.slice(1) : "";
  const content = (entry.enhanced_text || entry.original_transcription || "No content");
  const rtl = isRTLText(content);
  const dirAttr = rtl ? 'direction:rtl;text-align:right;' : '';
  const first = escapeHtml(content.charAt(0));
  const rest = escMultiline(content.slice(1));

  const photoHTML = buildImageGalleryHTML(entry.photoUrls || [], config.photoSize || "medium", rtl);
  const reflectionHTML = buildSoulReflectionHTML(entry.soul_reflection || "", fs.body);

  const inner = `
    <div style="width:100%;height:100%;background-color:white;padding:${cssPx(60)}px ${cssPx(56)}px;position:relative;overflow:hidden;${dirAttr}${entryTypography}">
      ${bgSVG}
      ${watermarkHTML}
      <div style="position:relative;z-index:1;">
        <div style="font-size:var(--entry-meta-font-size) !important;color:#9ca3af;letter-spacing:0.06em;margin-bottom:${cssPx(6)}px;">${escapeHtml(date)}${mood ? ` · ${escapeHtml(mood)}` : ""}</div>
        <div style="font-size:var(--entry-title-font-size) !important;font-weight:700;color:#0a0a0a;line-height:1.1;margin-bottom:${cssPx(8)}px;font-style:italic;">${escapeHtml(smartTitleCase(entry.title || "Untitled Entry"))}</div>
        <div style="width:${cssPx(48)}px;height:${cssPx(2)}px;background:#0a0a0a;margin:${cssPx(14)}px 0 ${cssPx(22)}px;"></div>
        <p class="pdf-entry-body" style="font-size:${fs.body}px !important;line-height:${RULED_LINE_SPACING_PX}px !important;padding:${RULED_TEXT_VERTICAL_PADDING_PX}px 0 !important;color:#374151;column-count:2;column-gap:${cssPx(24)}px;">
          <span style="float:left;font-size:${fs.body * 3.4}px;line-height:0.85;font-weight:700;padding:${cssPx(6)}px ${cssPx(8)}px 0 0;color:#0a0a0a;">${first}</span>${rest}
        </p>
        ${photoHTML}
        ${reflectionHTML}
      </div>
    </div>`;
  return buildPageHTML(inner, fontCSS, fontImportUrl, fs.body);
};

// ── Photo-Forward layout: hero photo top, text below ──
const buildPhotoForwardEntryHTML = (
  entry: JournalEntry,
  config: BookConfig,
  fontCSS: string,
  fontImportUrl: string
): string => {
  const bgSVG = getPageBackgroundHTML(config.background, PAGE_W_PX, PAGE_H_PX);
  const watermarkHTML = config.watermark
    ? `<div style="position:absolute;bottom:${cssPx(30)}px;right:${cssPx(36)}px;font-size:24px;opacity:0.06;font-family:Georgia,serif;z-index:2;">✦</div>`
    : "";
  const fs = getFontSizePx(config.fontSize || "medium");
  const entryTypography = getEntryTypographyStyle(config.fontSize || "medium");
  const date = format(new Date(entry.created_at), "EEEE, MMMM d, yyyy");
  const mood = entry.mood ? entry.mood.charAt(0).toUpperCase() + entry.mood.slice(1) : "";
  const content = (entry.enhanced_text || entry.original_transcription || "No content");
  const rtl = isRTLText(content);
  const dirAttr = rtl ? 'direction:rtl;text-align:right;' : '';
  const displayContent = escMultiline(content);

  const heroPhoto = entry.photoUrls && entry.photoUrls.length > 0
    ? `<div class="pdf-image-frame" style="width:100%;height:${Math.round(PAGE_H_PX * 0.42)}px;margin:0 0 ${cssPx(28)}px;border-radius:0;overflow:hidden;">
        <img class="pdf-hero-image" src="${entry.photoUrls[0]}" crossorigin="anonymous" />
      </div>`
    : `<div style="width:100%;height:${Math.round(PAGE_H_PX * 0.18)}px;margin-bottom:${cssPx(28)}px;background:linear-gradient(135deg,#fef3c7,#fde68a);border-radius:0;"></div>`;

  const extraPhotos = (entry.photoUrls && entry.photoUrls.length > 1)
    ? buildImageGalleryHTML(entry.photoUrls.slice(1), config.photoSize || "small", rtl)
    : "";
  const reflectionHTML = buildSoulReflectionHTML(entry.soul_reflection || "", fs.body);

  const inner = `
    <div style="width:100%;height:100%;background-color:white;position:relative;overflow:hidden;${dirAttr}${entryTypography}">
      ${bgSVG}
      ${watermarkHTML}
      <div style="position:relative;z-index:1;">
        ${heroPhoto}
        <div style="padding:0 ${cssPx(56)}px ${cssPx(60)}px;">
          <div style="font-size:var(--entry-meta-font-size) !important;color:#9ca3af;letter-spacing:0.06em;margin-bottom:${cssPx(8)}px;">${escapeHtml(date)}${mood ? ` · ${escapeHtml(mood)}` : ""}</div>
          <div style="font-size:var(--entry-title-font-size) !important;font-weight:600;color:#0a0a0a;margin-bottom:${cssPx(18)}px;">${escapeHtml(smartTitleCase(entry.title || "Untitled Entry"))}</div>
          <p class="pdf-entry-body" style="font-size:${fs.body}px !important;line-height:${RULED_LINE_SPACING_PX}px !important;padding:${RULED_TEXT_VERTICAL_PADDING_PX}px 0 !important;color:#374151;">${displayContent}</p>
          ${extraPhotos}
          ${reflectionHTML}
        </div>
      </div>
    </div>`;
  return buildPageHTML(inner, fontCSS, fontImportUrl, fs.body);
};

const buildEntryByLayout = (
  entry: JournalEntry,
  config: BookConfig,
  fontCSS: string,
  fontImportUrl: string
): string => {
  if (config.layout === "magazine") return buildMagazineEntryHTML(entry, config, fontCSS, fontImportUrl);
  if (config.layout === "photo-forward") return buildPhotoForwardEntryHTML(entry, config, fontCSS, fontImportUrl);
  return buildSingleEntryHTML(entry, config, fontCSS, fontImportUrl);
};
const buildBackCoverHTML = (fontCSS: string, fontImportUrl: string): string => {
  const inner = `
    <div style="width:100%;height:100%;background:#f5f5f4;display:flex;flex-direction:column;align-items:center;justify-content:center;">
      <div style="font-size:18px;font-style:italic;color:#78716c;text-align:center;max-width:${cssPx(320)}px;margin-bottom:${cssPx(24)}px;line-height:1.6;">
        "Every page is a piece of your soul."
      </div>
      <div style="width:${cssPx(50)}px;height:${cssPx(1)}px;background:#d6d3d1;margin-bottom:${cssPx(16)}px;"></div>
      <div style="font-size:10px;color:#a8a29e;letter-spacing:0.12em;">Soul Journal · ${new Date().getFullYear()}</div>
    </div>`;

  return buildPageHTML(inner, fontCSS, fontImportUrl);
};

const getPhotoDimensions = (size: PhotoSize): { w: number; h: number } => {
  switch (size) {
    case "small": return { w: cssPx(100), h: cssPx(75) };
    case "large": return { w: cssPx(240), h: cssPx(180) };
    case "medium":
    default: return { w: cssPx(160), h: cssPx(120) };
  }
};

const ENTRIES_PER_PAGE = 3;

// ── Preview: render a single entry page to a data URL ──
export const generatePreviewDataURL = async (
  config: BookConfig,
  sampleEntry: JournalEntry
): Promise<string> => {
  const fontConfig = getFontConfig(config.font);

  // Preload font
  const preloadLink = document.createElement("link");
  preloadLink.href = fontConfig.importUrl;
  preloadLink.rel = "stylesheet";
  document.head.appendChild(preloadLink);
  await document.fonts.ready;
  await new Promise((r) => setTimeout(r, 300));

  // Pre-load images to base64
  const [processedEntry] = await preloadEntryImages([sampleEntry]);

  const html = buildEntryByLayout(processedEntry, config, fontConfig.css, fontConfig.importUrl);
  const canvas = await renderHTMLToCanvas(html);
  return canvas.toDataURL("image/png");
};

export const generateAndDownloadPDF = async (
  config: BookConfig,
  entries: JournalEntry[],
  onProgress?: (msg: string) => void
): Promise<void> => {
  const fontConfig = getFontConfig(config.font);
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: [PAGE_W_MM, PAGE_H_MM] });

  onProgress?.("Loading font...");
  const preloadLink = document.createElement("link");
  preloadLink.href = fontConfig.importUrl;
  preloadLink.rel = "stylesheet";
  document.head.appendChild(preloadLink);
  await document.fonts.ready;
  await new Promise((r) => setTimeout(r, 500));

  onProgress?.("Preparing images...");

  // Also convert avatar to base64 if present
  const processedConfig = { ...config };
  if (config.showAvatar && config.avatarUrl) {
    processedConfig.avatarUrl = await imageToBase64(config.avatarUrl);
  }

  onProgress?.("Rendering cover...");
  const coverHTML = buildCoverHTML(processedConfig, fontConfig.css, fontConfig.importUrl);
  const coverCanvas = await renderHTMLToCanvas(coverHTML);
  addCanvasToPDF(pdf, coverCanvas, false);

  if (processedConfig.layout === "one-per-page" || processedConfig.layout === "magazine" || processedConfig.layout === "photo-forward") {
    for (let i = 0; i < entries.length; i++) {
      onProgress?.(`Preparing entry ${i + 1} of ${entries.length}...`);
      const [entryWithPhotos] = await preloadEntryImages([entries[i]]);
      onProgress?.(`Rendering entry ${i + 1} of ${entries.length}...`);
      const html = buildEntryByLayout(entryWithPhotos, processedConfig, fontConfig.css, fontConfig.importUrl);
      const canvas = await renderHTMLToCanvas(html);
      addCanvasToPDF(pdf, canvas, true);
    }
  } else {
    const chunks: JournalEntry[][] = [];
    for (let i = 0; i < entries.length; i += ENTRIES_PER_PAGE) {
      chunks.push(entries.slice(i, i + ENTRIES_PER_PAGE));
    }
    for (let i = 0; i < chunks.length; i++) {
      onProgress?.(`Preparing page ${i + 1} of ${chunks.length}...`);
      const pageEntries = await preloadEntryImages(chunks[i]);
      onProgress?.(`Rendering page ${i + 1} of ${chunks.length}...`);
      const html = buildEntryPageHTML(pageEntries, processedConfig, fontConfig.css, fontConfig.importUrl);
      const canvas = await renderHTMLToCanvas(html);
      addCanvasToPDF(pdf, canvas, true);
    }
  }

  onProgress?.("Rendering back cover...");
  const backHTML = buildBackCoverHTML(fontConfig.css, fontConfig.importUrl);
  const backCanvas = await renderHTMLToCanvas(backHTML);
  addCanvasToPDF(pdf, backCanvas, true);

  onProgress?.("Saving PDF...");
  pdf.save(`Soul-Journal-${config.userName.replace(/\s+/g, "-")}.pdf`);
};

// Legacy HTML export
export const generateBookHTML = (config: BookConfig, entries: JournalEntry[]): string => {
  const fontConfig = getFontConfig(config.font);
  const coverColor = coverTextColors[config.cover];
  const coverGradient = coverGradients[config.cover];
  const isOnePerPage = config.layout === "one-per-page";
  const watermarkHTML = config.watermark
    ? `<div style="position:absolute;bottom:20px;right:24px;font-size:18px;opacity:0.06;font-family:Georgia,serif;">✦</div>`
    : "";

  let html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Soul Journal — ${config.userName}</title>
<link href="${fontConfig.importUrl}" rel="stylesheet">
<style>
  @page { size: A5; margin: 15mm 12mm 15mm 18mm; }
  :root { --print-body-font-size: ${getFontSizePx(config.fontSize || "medium").body}px; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { font-size: var(--print-body-font-size) !important; }
  body { font-family: ${fontConfig.css}; color: #1a1a1a; }
  .pdf-entry-body, .entry-content, .journal-entry-content, .entry-body { font-size: var(--print-body-font-size) !important; }
  .cover-page { width:100%;height:100vh;background:${coverGradient};display:flex;flex-direction:column;align-items:center;justify-content:center;page-break-after:always;position:relative;overflow:hidden; }
  .cover-page .cover-text { color:${coverColor};text-align:center;position:relative;z-index:2; }
  .cover-page .cover-subtitle { font-size:25px !important;letter-spacing:0.3em;text-transform:uppercase;opacity:0.7;margin-bottom:8px; }
  .cover-page .cover-name { font-size:25px !important;font-weight:600;margin-bottom:4px;${config.cover === "minimalist" ? "font-style:italic;" : ""} }
  .cover-page .cover-year { font-size:25px !important;letter-spacing:0.2em;text-transform:uppercase;opacity:0.5;margin-top:12px; }
  .cover-avatar { width:72px;height:72px;border-radius:50%;object-fit:cover;border:2px solid ${config.cover === "minimalist" || config.cover === "botanical" ? "#d6d3d1" : "rgba(255,255,255,0.3)"};margin-bottom:16px; }
  .entry-page { width:100%;min-height:${isOnePerPage ? "100vh" : "auto"};padding:48px 36px;position:relative;background-color:white;${isOnePerPage ? "page-break-after:always;" : ""} }
  .entry-title { font-size:25px !important;font-weight:600;color:#0a0a0a;margin-bottom:6px; }
  .entry-meta { font-size:25px !important;color:#9ca3af;margin-bottom:16px;font-style:italic; }
  .mood-badge { display:inline-block;background:#f5f5f5;padding:2px 8px;border-radius:10px;font-size:25px !important;margin-left:8px;font-style:normal; }
  .entry-content { display:block;font-size:${getFontSizePx(config.fontSize || "medium").body}px !important;line-height:1.9;color:#374151;overflow-wrap:anywhere; }
  .entry-divider { height:1px;background:#e5e7eb;margin:32px 0; }
  .back-cover { width:100%;height:100vh;background:#f5f5f4;display:flex;flex-direction:column;align-items:center;justify-content:center;page-break-before:always; }
  .back-quote { font-size:14px;font-style:italic;color:#78716c;text-align:center;max-width:240px;margin-bottom:16px; }
  .back-line { width:40px;height:1px;background:#d6d3d1;margin-bottom:12px; }
  .back-brand { font-size:8px;color:#a8a29e;text-transform:uppercase;letter-spacing:0.3em; }
  @media print { .cover-page{height:100vh;} .entry-page{${isOnePerPage ? "height:100vh;" : ""}} .back-cover{height:100vh;} }
</style></head><body>`;

  html += `<div class="cover-page">`;
  if (config.cover === "nebula") {
    html += `<div style="position:absolute;top:0;right:0;width:200px;height:200px;background:rgba(255,255,255,0.08);border-radius:50%;filter:blur(60px);"></div>`;
    html += `<div style="position:absolute;bottom:0;left:0;width:250px;height:250px;background:rgba(236,72,153,0.15);border-radius:50%;filter:blur(60px);"></div>`;
  }
  if (config.cover === "midnight") {
    for (let i = 0; i < 20; i++) {
      const top = 5 + Math.random() * 90, left = 5 + Math.random() * 90, size = 1 + Math.random() * 2;
      html += `<div style="position:absolute;top:${top}%;left:${left}%;width:${size}px;height:${size}px;background:rgba(255,255,255,0.3);border-radius:50%;"></div>`;
    }
  }
  html += `<div class="cover-text">`;
  if (config.showAvatar && config.avatarUrl) {
    html += `<img class="cover-avatar" src="${config.avatarUrl}" alt="Avatar" />`;
  }
  html += `<div class="cover-subtitle">The Soul Journal of</div>`;
  html += `<div class="cover-name">${escapeHtml(config.userName)}</div>`;
  html += `<div class="cover-year">${escapeHtml(config.yearRange)}</div>`;
  html += `</div></div>`;

  entries.forEach((entry, idx) => {
    const date = format(new Date(entry.created_at), "EEEE, MMMM d, yyyy");
    const mood = entry.mood ? entry.mood.charAt(0).toUpperCase() + entry.mood.slice(1) : "";
    const content = escMultiline(entry.enhanced_text || entry.original_transcription || "No content");
    html += `<div class="entry-page">`;
    html += watermarkHTML;
    html += `<div class="entry-title">${escapeHtml(entry.title || "Untitled Entry")}</div>`;
    html += `<div class="entry-meta">${escapeHtml(date)}${mood ? `<span class="mood-badge">${escapeHtml(mood)}</span>` : ""}</div>`;
    html += `<p class="entry-content" style="font-size:${getFontSizePx(config.fontSize || "medium").body}px !important;line-height:1.9;color:#374151;overflow-wrap:anywhere;">${content}</p>`;
    if (!isOnePerPage && idx < entries.length - 1) html += `<div class="entry-divider"></div>`;
    html += `</div>`;
  });

  html += `<div class="back-cover">`;
  html += `<div class="back-quote">"Every page is a piece of your soul."</div>`;
  html += `<div class="back-line"></div>`;
  html += `<div class="back-brand">Soul Journal · ${new Date().getFullYear()}</div>`;
  html += `</div></body></html>`;
  return html;
};

export const openBookPDF = (html: string) => {
  const printWindow = window.open("", "_blank");
  if (printWindow) {
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.onload = () => { printWindow.print(); };
  }
};
