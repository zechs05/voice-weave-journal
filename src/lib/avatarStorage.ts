import { supabase } from "@/integrations/supabase/client";

const AVATAR_BUCKET = "avatars";
const SIGNED_URL_TTL_SECONDS = 60 * 60;

export const getAvatarStoragePath = (value: string): string => {
  const marker = "/storage/v1/object/public/avatars/";
  const markerIndex = value.indexOf(marker);

  if (markerIndex === -1) return value.split("?")[0];

  return decodeURIComponent(value.slice(markerIndex + marker.length).split("?")[0]);
};

export const getAvatarSignedUrl = async (value: string | null): Promise<string | null> => {
  if (!value) return null;

  const { data, error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .createSignedUrl(getAvatarStoragePath(value), SIGNED_URL_TTL_SECONDS);

  if (error) {
    console.error("Error creating private avatar URL:", error);
    return null;
  }

  return data.signedUrl;
};
