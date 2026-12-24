import { useEffect, useState, useRef } from "react";
import { motion } from "framer-motion";
import { Camera, Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

interface AvatarUploadProps {
  userId: string;
  currentAvatarUrl: string | null;
  displayName: string;
  onAvatarChange: (url: string) => void;
}

const AVATAR_BUCKET = "avatars";
const SIGNED_URL_TTL_SECONDS = 60 * 60;

const getAvatarStoragePath = (value: string): string => {
  const marker = "/storage/v1/object/public/avatars/";
  const markerIndex = value.indexOf(marker);

  if (markerIndex === -1) return value.split("?")[0];

  return decodeURIComponent(
    value.slice(markerIndex + marker.length).split("?")[0],
  );
};

const AvatarUpload = ({ userId, currentAvatarUrl, displayName, onAvatarChange }: AvatarUploadProps) => {
  const [uploading, setUploading] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    let active = true;

    const loadAvatar = async () => {
      if (!currentAvatarUrl) {
        setAvatarUrl(null);
        return;
      }

      try {
        const storagePath = getAvatarStoragePath(currentAvatarUrl);
        const { data, error } = await supabase.storage
          .from(AVATAR_BUCKET)
          .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);

        if (error) throw error;
        if (active) setAvatarUrl(data.signedUrl);
      } catch (error) {
        console.error("Error loading private avatar:", error);
        if (active) setAvatarUrl(null);
      }
    };

    void loadAvatar();

    return () => {
      active = false;
    };
  }, [currentAvatarUrl]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast({
        title: "Invalid file type",
        description: "Please select an image file.",
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: "File too large",
        description: "Please select an image under 5MB.",
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }

    setUploading(true);

    try {
      const fileExt = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const fileName = `${userId}/${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from(AVATAR_BUCKET)
        .upload(fileName, file, {
          cacheControl: "3600",
          upsert: true,
          contentType: file.type,
        });

      if (uploadError) throw uploadError;

      const { data: signedData, error: signedUrlError } = await supabase.storage
        .from(AVATAR_BUCKET)
        .createSignedUrl(fileName, SIGNED_URL_TTL_SECONDS);

      if (signedUrlError) throw signedUrlError;

      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: fileName })
        .eq("id", userId);

      if (updateError) throw updateError;

      setAvatarUrl(signedData.signedUrl);
      onAvatarChange(fileName);

      toast({
        title: "Avatar updated!",
        description: "Your profile picture has been saved privately.",
      });
    } catch (error) {
      console.error("Error uploading avatar:", error);
      toast({
        title: "Upload failed",
        description: error instanceof Error ? error.message : "Failed to upload avatar",
        variant: "destructive",
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const firstName = displayName.split(" ")[0];

  return (
    <div className="relative">
      <Avatar className="w-28 h-28 border-4 border-primary/30">
        <AvatarImage src={avatarUrl || undefined} />
        <AvatarFallback className="bg-gradient-to-br from-primary/40 to-purple-400/40 text-2xl font-display">
          {firstName.charAt(0)}
        </AvatarFallback>
      </Avatar>

      <motion.button
        type="button"
        className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-charcoal dark:bg-primary text-white flex items-center justify-center disabled:opacity-50"
        onClick={() => fileInputRef.current?.click()}
        disabled={uploading}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.9 }}
        aria-label="Change profile picture"
      >
        {uploading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Camera className="w-4 h-4" />
        )}
      </motion.button>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileSelect}
      />
    </div>
  );
};

export default AvatarUpload;
