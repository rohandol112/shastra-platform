import { Button } from "@/components/ui/button";
import { apiErrorMessage } from "@/lib/api";
import { mediaApi, uploadApi } from "@/modules/media/api";
import { AlertCircle, CheckCircle2, ImageIcon, Loader2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ProtectedImage } from "./ProtectedImage";

export const MAX_IMAGE_BYTES = 204800; // 200 KB

interface ImageUploaderProps {
  purpose: "avatar" | "problem_image";
  onUploadSuccess: (mediaId: string) => void;
  onRemove?: () => void;
  currentMediaId?: string | null;
  currentImageUrl?: string | null;
  className?: string;
}

export function ImageUploader({
  purpose,
  onUploadSuccess,
  onRemove,
  currentMediaId,
  currentImageUrl,
  className = "",
}: ImageUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (currentMediaId) {
      setPreviewUrl(mediaApi.url(currentMediaId));
    } else if (currentImageUrl) {
      setPreviewUrl(currentImageUrl);
    } else {
      setPreviewUrl(null);
    }
  }, [currentMediaId, currentImageUrl]);

  const processFile = async (file: File) => {
    setErrorMsg(null);
    setSuccessMsg(null);

    // 1. Strict 200 KB client-side validation
    if (file.size > MAX_IMAGE_BYTES) {
      setErrorMsg(
        `This image is over 200 KB (${(file.size / 1024).toFixed(1)} KB). Compress or resize it, then try again.`,
      );
      return;
    }

    // 2. MIME type check
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      setErrorMsg("Only JPG, PNG, and WebP images are allowed. (SVG is not permitted)");
      return;
    }

    // 3. Local object URL preview
    const localUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(localUrl);

    // 4. Auto-upload to backend API
    setIsUploading(true);
    try {
      const uploadImage =
        purpose === "problem_image" ? uploadApi.uploadProblemImage : uploadApi.uploadAvatar;
      const { mediaId } = await uploadImage(file);
      onUploadSuccess(mediaId);
      setSuccessMsg("Image uploaded successfully!");
    } catch (err) {
      setErrorMsg(apiErrorMessage(err, "Failed to upload image"));
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleRemove = () => {
    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (onRemove) {
      onRemove();
    }
  };

  return (
    <div className={`space-y-3 ${className}`}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />

      {!previewUrl ? (
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`border-2 border-dashed p-6 rounded-2xl transition-all duration-200 cursor-pointer flex flex-col items-center justify-center gap-2 group text-center ${
            isDragging
              ? "border-primary bg-primary/10 scale-[1.01]"
              : "border-border/80 hover:border-primary/50 bg-card/40 hover:bg-card/70"
          }`}
        >
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center transition-transform ${
              isDragging
                ? "bg-primary text-primary-foreground scale-110"
                : "bg-primary/10 text-primary group-hover:scale-105"
            }`}
          >
            <Upload className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-bold text-foreground">
              {isDragging ? "Drop image file here..." : "Click or drag & drop diagram image"}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">JPG, PNG, WebP (Max 200 KB)</p>
          </div>
        </div>
      ) : (
        <div className="relative rounded-2xl border border-border/80 overflow-hidden bg-card/60 p-3 flex flex-col items-center">
          <ProtectedImage
            mediaId={currentMediaId}
            fallbackUrl={previewUrl}
            alt="Uploaded Preview"
            className="max-h-56 rounded-xl object-contain shadow-md mb-2 border border-border/40"
          />
          <div className="flex items-center justify-between w-full pt-2 border-t border-border/40 text-xs">
            <span className="font-semibold text-muted-foreground flex items-center gap-1.5">
              {isUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  Uploading...
                </>
              ) : successMsg ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  Uploaded ({selectedFile ? `${(selectedFile.size / 1024).toFixed(1)} KB` : "Saved"}
                  )
                </>
              ) : (
                <>
                  <ImageIcon className="w-3.5 h-3.5 text-primary" />
                  Image Attached
                </>
              )}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
              >
                Change
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-red-400 hover:text-red-300 hover:bg-red-500/10"
                onClick={handleRemove}
                disabled={isUploading}
              >
                <X className="w-3.5 h-3.5 mr-1" />
                Remove
              </Button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
