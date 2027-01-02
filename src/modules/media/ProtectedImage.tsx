import { mediaApi } from "@/modules/media/api";
import { memo, useEffect, useState } from "react";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ImageOff, Loader2, ZoomIn } from "lucide-react";

interface ProtectedImageProps {
  mediaId?: string | null;
  fallbackUrl?: string | null;
  alt?: string;
  className?: string;
  enableZoom?: boolean;
}

export const ProtectedImage = memo(function ProtectedImage({
  mediaId,
  fallbackUrl,
  alt = "Question Diagram",
  className = "",
  enableZoom = true,
}: ProtectedImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isError, setIsError] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);

  useEffect(() => {
    let active = true;
    let currentObjectUrl: string | null = null;

    if (!mediaId) {
      setBlobUrl(null);
      return;
    }

    setIsLoading(true);
    setIsError(false);

    mediaApi
      .fetchProtectedImage(mediaId)
      .then((url) => {
        if (active) {
          currentObjectUrl = url;
          setBlobUrl(url);
        } else {
          URL.revokeObjectURL(url);
        }
      })
      .catch((err) => {
        if (active) {
          console.error("Failed to load protected problem image:", err);
          setIsError(true);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
      if (currentObjectUrl) {
        URL.revokeObjectURL(currentObjectUrl);
      }
    };
  }, [mediaId]);

  const displayUrl = mediaId ? blobUrl : fallbackUrl;

  if (mediaId && isLoading) {
    return (
      <div
        className={`flex items-center justify-center p-8 rounded-xl bg-card/40 border border-border/40 ${className}`}
      >
        <Loader2 className="w-6 h-6 animate-spin text-primary mr-2" />
        <span className="text-xs text-muted-foreground font-medium">Loading diagram...</span>
      </div>
    );
  }

  if (mediaId && (isError || !blobUrl)) {
    return (
      <div
        className={`flex items-center justify-center p-6 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 ${className}`}
      >
        <ImageOff className="w-5 h-5 mr-2" />
        <span className="text-xs font-semibold">Diagram image unavailable</span>
      </div>
    );
  }

  if (!displayUrl) return null;

  return (
    <>
      <div className="relative group inline-block max-w-full">
        <img
          src={displayUrl}
          alt={alt}
          className={`${className} ${enableZoom ? "cursor-zoom-in transition-transform duration-200 group-hover:scale-[1.01]" : ""}`}
          onClick={() => enableZoom && setIsZoomed(true)}
        />
        {enableZoom && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsZoomed(true);
            }}
            className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-background/90 text-foreground border border-border/80 shadow-md backdrop-blur-md opacity-80 group-hover:opacity-100 transition-opacity hover:bg-primary hover:text-primary-foreground"
            title="Click to zoom image"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* High-Resolution Zoom Lightbox Modal */}
      {enableZoom && (
        <Dialog open={isZoomed} onOpenChange={setIsZoomed}>
          <DialogContent className="max-w-4xl p-2 bg-card/95 backdrop-blur-2xl border border-border/80 shadow-2xl flex flex-col items-center">
            <DialogTitle className="sr-only">{alt} Fullscreen Lightbox</DialogTitle>
            <div className="relative w-full flex justify-center p-4 max-h-[85vh] overflow-auto">
              <img
                src={displayUrl}
                alt={alt}
                className="max-h-[80vh] w-auto object-contain rounded-xl shadow-lg"
              />
            </div>
            <div className="w-full flex items-center justify-between px-4 py-2 border-t border-border/40 text-xs text-muted-foreground">
              <span className="font-semibold">{alt}</span>
              <span className="text-[11px] italic">
                Click outside or ESC to close high-resolution view
              </span>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
});
