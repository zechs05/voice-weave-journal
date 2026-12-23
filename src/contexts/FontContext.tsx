import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
  useCallback,
  useRef,
} from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export interface FontOption {
  id: string;
  name: string;
  family: string;
  importUrl: string;
  cursive?: boolean;
}

export const FONT_OPTIONS: FontOption[] = [
  { id: "inter", name: "Inter (Modern)", family: "'Inter', sans-serif", importUrl: "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" },
  { id: "playfair", name: "Playfair (Classic)", family: "'Playfair Display', Georgia, serif", importUrl: "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700&display=swap" },
  { id: "dancing", name: "Dancing Script", family: "'Dancing Script', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Dancing+Script:wght@400;600;700&display=swap", cursive: true },
  { id: "caveat", name: "Caveat (Phitradesign)", family: "'Caveat', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Caveat:wght@400;600;700&display=swap", cursive: true },
  { id: "shadows", name: "Shadows Into Light", family: "'Shadows Into Light', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Shadows+Into+Light&display=swap", cursive: true },
  { id: "sacramento", name: "Sacramento (Agata)", family: "'Sacramento', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Sacramento&display=swap", cursive: true },
  { id: "kalam", name: "Kalam (Alanis)", family: "'Kalam', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Kalam:wght@400;700&display=swap", cursive: true },
  { id: "alex-brush", name: "Alex Brush (Honey Script)", family: "'Alex Brush', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Alex+Brush&display=swap", cursive: true },
  { id: "euphoria", name: "Euphoria Script", family: "'Euphoria Script', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Euphoria+Script&display=swap", cursive: true },
  { id: "great-vibes", name: "Great Vibes (Scriptina)", family: "'Great Vibes', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Great+Vibes&display=swap", cursive: true },
  { id: "tangerine", name: "Tangerine (Anke)", family: "'Tangerine', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Tangerine:wght@400;700&display=swap", cursive: true },
  { id: "patrick", name: "Patrick Hand (Gravity)", family: "'Patrick Hand', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Patrick+Hand&display=swap", cursive: true },
  { id: "petit-formal", name: "Petit Formal (Quilline)", family: "'Petit Formal Script', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Petit+Formal+Script&display=swap", cursive: true },
  { id: "satisfy", name: "Satisfy (Farewell)", family: "'Satisfy', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Satisfy&display=swap", cursive: true },
  { id: "arizonia", name: "Arizonia", family: "'Arizonia', cursive", importUrl: "https://fonts.googleapis.com/css2?family=Arizonia&display=swap", cursive: true },
  { id: "system", name: "System Default", family: "system-ui, sans-serif", importUrl: "" },
];

const DEFAULT_FONT = "inter";
const DEFAULT_SIZE = 16;
const FONT_STORAGE_KEY = "app-font";
const SIZE_STORAGE_KEY = "app-font-size";
const LOCAL_SELECTION_KEY = "app-font-preferences-locally-selected";

interface FontContextValue {
  font: string;
  fontSize: number;
  setFont: (id: string) => void;
  setFontSize: (n: number) => void;
  saving: boolean;
  saveError: string | null;
  isCursive: boolean;
}

const FontContext = createContext<FontContextValue | undefined>(undefined);

const getUserStorageKey = (key: string, userId: string) => `${key}:${userId}`;

const readStoredFont = (userId?: string): string => {
  const stored = userId
    ? localStorage.getItem(getUserStorageKey(FONT_STORAGE_KEY, userId)) ??
      localStorage.getItem(FONT_STORAGE_KEY)
    : localStorage.getItem(FONT_STORAGE_KEY);

  return FONT_OPTIONS.some((option) => option.id === stored) ? stored! : DEFAULT_FONT;
};

const readStoredSize = (userId?: string): number => {
  const stored = userId
    ? localStorage.getItem(getUserStorageKey(SIZE_STORAGE_KEY, userId)) ??
      localStorage.getItem(SIZE_STORAGE_KEY)
    : localStorage.getItem(SIZE_STORAGE_KEY);
  const parsed = stored === null ? DEFAULT_SIZE : Number(stored);

  return Number.isInteger(parsed) && parsed >= 12 && parsed <= 24
    ? parsed
    : DEFAULT_SIZE;
};

const hasLocalSelection = (userId?: string): boolean => {
  const hasStoredFont = userId
    ? localStorage.getItem(getUserStorageKey(FONT_STORAGE_KEY, userId)) !== null ||
      localStorage.getItem(FONT_STORAGE_KEY) !== null
    : localStorage.getItem(FONT_STORAGE_KEY) !== null;
  const hasStoredSize = userId
    ? localStorage.getItem(getUserStorageKey(SIZE_STORAGE_KEY, userId)) !== null ||
      localStorage.getItem(SIZE_STORAGE_KEY) !== null
    : localStorage.getItem(SIZE_STORAGE_KEY) !== null;

  return hasStoredFont || hasStoredSize || (
    userId
      ? localStorage.getItem(getUserStorageKey(LOCAL_SELECTION_KEY, userId)) === "true" ||
        localStorage.getItem(LOCAL_SELECTION_KEY) === "true"
      : localStorage.getItem(LOCAL_SELECTION_KEY) === "true"
  );
};

const markLocalSelection = (userId?: string) => {
  localStorage.setItem(LOCAL_SELECTION_KEY, "true");
  if (userId) {
    localStorage.setItem(getUserStorageKey(LOCAL_SELECTION_KEY, userId), "true");
  }
};

const storePreferences = (font: string, size: number, userId?: string) => {
  localStorage.setItem(FONT_STORAGE_KEY, font);
  localStorage.setItem(SIZE_STORAGE_KEY, String(size));

  if (userId) {
    localStorage.setItem(getUserStorageKey(FONT_STORAGE_KEY, userId), font);
    localStorage.setItem(getUserStorageKey(SIZE_STORAGE_KEY, userId), String(size));
  }
};

const injectFontLink = (importUrl: string) => {
  if (!importUrl) return;

  const id = `font-link-${btoa(importUrl).slice(0, 24)}`;
  if (document.getElementById(id)) return;

  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = importUrl;
  document.head.appendChild(link);
};

const applyFontGlobally = (fontId: string, size: number) => {
  const option = FONT_OPTIONS.find((item) => item.id === fontId) ?? FONT_OPTIONS[0];
  injectFontLink(option.importUrl);

  // The selected family is authoritative for both body text and headings.
  const displayFamily = option.family;

  const root = document.documentElement;
  root.style.setProperty("--app-font", option.family);
  root.style.setProperty("--app-display-font", displayFamily);
  root.style.setProperty("font-size", `${size}px`);
  root.setAttribute("data-font", option.id);
};

export const FontProvider = ({ children }: { children: ReactNode }) => {
  const { user, loading: authLoading } = useAuth();

  // Inter (Modern) is the explicit default. A valid saved preference takes
  // priority, and its CSS variables are written during state initialization.
  const [font, setFontState] = useState<string>(() => {
    const storedFont = readStoredFont(user?.id);
    const initialFont = storedFont || "inter";
    applyFontGlobally(initialFont, readStoredSize(user?.id));
    return initialFont;
  });
  const [fontSize, setFontSizeState] = useState<number>(() => readStoredSize(user?.id));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const fontRef = useRef(font);
  const fontSizeRef = useRef(fontSize);
  const preferenceVersionRef = useRef(0);
  const pendingWritesRef = useRef(0);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    // Do not treat the temporary null user during session restoration as a
    // signed-out state. Wait until AuthProvider has resolved the session.
    if (authLoading) return;

    const userId = user?.id;

    if (!userId) {
      const localFont = readStoredFont();
      const localSize = readStoredSize();
      fontRef.current = localFont;
      fontSizeRef.current = localSize;
      applyFontGlobally(localFont, localSize);
      setFontState(localFont);
      setFontSizeState(localSize);
      return;
    }

    let active = true;
    const versionAtStart = preferenceVersionRef.current;

    const loadPreferences = async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("app_font, app_font_size")
        .eq("id", userId)
        .maybeSingle();

      if (!active) return;

      if (error) {
        console.error("Unable to load font preferences:", error);
        return;
      }

      // Local selections remain authoritative across reloads. A stale database
      // value must never replace a preference explicitly chosen on this device.
      if (preferenceVersionRef.current !== versionAtStart) return;

      if (hasLocalSelection(userId)) {
        const localFont = readStoredFont(userId);
        const localSize = readStoredSize(userId);
        fontRef.current = localFont;
        fontSizeRef.current = localSize;
        applyFontGlobally(localFont, localSize);
        setFontState(localFont);
        setFontSizeState(localSize);
        return;
      }

      const dbFont =
        data?.app_font && FONT_OPTIONS.some((option) => option.id === data.app_font)
          ? data.app_font
          : readStoredFont(userId);
      const dbSize =
        typeof data?.app_font_size === "number" &&
        Number.isInteger(data.app_font_size) &&
        data.app_font_size >= 12 &&
        data.app_font_size <= 24
          ? data.app_font_size
          : readStoredSize(userId);

      fontRef.current = dbFont;
      fontSizeRef.current = dbSize;
      applyFontGlobally(dbFont, dbSize);
      setFontState(dbFont);
      setFontSizeState(dbSize);
      storePreferences(dbFont, dbSize, userId);
    };

    void loadPreferences();

    return () => {
      active = false;
    };
  }, [authLoading, user?.id]);

  const persist = useCallback(
    (nextFont: string, nextSize: number, userId?: string) => {
      storePreferences(nextFont, nextSize, userId);
      setSaveError(null);

      if (!userId) return;

      pendingWritesRef.current += 1;
      setSaving(true);

      writeQueueRef.current = writeQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const { error } = await supabase
            .from("profiles")
            .update({
              app_font: nextFont,
              app_font_size: nextSize,
            })
            .eq("id", userId);

          if (error) throw error;
        })
        .catch((error: unknown) => {
          console.error("Unable to save font preferences:", error);
          setSaveError("Your font preference is saved on this device, but syncing to your account failed.");
        })
        .finally(() => {
          pendingWritesRef.current -= 1;
          if (pendingWritesRef.current === 0) setSaving(false);
        });
    },
    []
  );

  const setFont = useCallback(
    (id: string) => {
      if (!FONT_OPTIONS.some((option) => option.id === id)) {
        console.error("Unknown font option:", id);
        return;
      }

      preferenceVersionRef.current += 1;
      fontRef.current = id;
      markLocalSelection(user?.id);

      // Update the root CSS variables synchronously in the interaction handler.
      const selectedOption = FONT_OPTIONS.find((option) => option.id === id)!;
      const displayFamily = selectedOption.family;
      const root = document.documentElement;
      root.style.setProperty("--app-font", selectedOption.family);
      root.style.setProperty("--app-display-font", displayFamily);
      root.setAttribute("data-font", selectedOption.id);

      setFontState(id);
      applyFontGlobally(id, fontSizeRef.current);
      persist(id, fontSizeRef.current, user?.id);
    },
    [persist, user?.id]
  );

  const setFontSize = useCallback(
    (size: number) => {
      if (!Number.isInteger(size) || size < 12 || size > 24) {
        console.error("Font size must be an integer between 12 and 24.");
        return;
      }

      preferenceVersionRef.current += 1;
      fontSizeRef.current = size;
      markLocalSelection(user?.id);
      setFontSizeState(size);
      applyFontGlobally(fontRef.current, size);
      persist(fontRef.current, size, user?.id);
    },
    [persist, user?.id]
  );

  return (
    <FontContext.Provider
      value={{
        font,
        fontSize,
        setFont,
        setFontSize,
        saving,
        saveError,
        isCursive: !!FONT_OPTIONS.find((option) => option.id === font)?.cursive,
      }}
    >
      {children}
    </FontContext.Provider>
  );
};

export const useFont = () => {
  const context = useContext(FontContext);
  if (!context) throw new Error("useFont must be used within FontProvider");
  return context;
};
