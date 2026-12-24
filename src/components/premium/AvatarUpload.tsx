import { useEffect, useState, useRef } from "react";
import { getAvatarSignedUrl } from "@/lib/avatarStorage";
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
        const signedUrl = await getAvatarSignedUrl(currentAvatarUrl);
        if (active) setAvatarUrl(signedUrl);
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

    const allowedTypes: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/avif": "avif",
    };
    if (!allowedTypes[file.type]) {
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
      const fileExt = allowedTypes[file.type];
      const fileName = `${userId}/${crypto.randomUUID()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from(AVATAR_BUCKET)
        .upload(fileName, file, {
          cacheControl: "3600",
          upsert: true,
          contentType: file.type,
        });

      if (uploadError) throw uploadError;

      const signedUrl = await getAvatarSignedUrl(fileName);
      if (!signedUrl) throw new Error("Unable to create a private avatar URL.");

      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: fileName })
        .eq("id", userId);

      if (updateError) throw updateError;

      setAvatarUrl(signedUrl);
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
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={handleFileSelect}
      />
    </div>
  );
};

export default AvatarUpload;
