"use client"

import { useState, useEffect } from "react"
import { mediaApi } from "@/lib/api"
import { Loader2, ImageOff } from "lucide-react"

interface ProtectedImageProps {
  mediaId?: string | null
  fallbackUrl?: string | null
  alt?: string
  className?: string
}

export function ProtectedImage({
  mediaId,
  fallbackUrl,
  alt = "Question Diagram",
  className = "",
}: ProtectedImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isError, setIsError] = useState(false)

  useEffect(() => {
    let active = true
    let currentObjectUrl: string | null = null

    if (!mediaId) {
      setBlobUrl(null)
      return
    }

    setIsLoading(true)
    setIsError(false)

    mediaApi
      .fetchProtectedImage(mediaId)
      .then((url) => {
        if (active) {
          currentObjectUrl = url
          setBlobUrl(url)
        } else {
          URL.revokeObjectURL(url)
        }
      })
      .catch((err) => {
        if (active) {
          console.error("Failed to load protected problem image:", err)
          setIsError(true)
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false)
        }
      })

    return () => {
      active = false
      if (currentObjectUrl) {
        URL.revokeObjectURL(currentObjectUrl)
      }
    }
  }, [mediaId])

  if (mediaId) {
    if (isLoading) {
      return (
        <div className={`flex items-center justify-center p-8 rounded-xl bg-card/40 border border-border/40 ${className}`}>
          <Loader2 className="w-6 h-6 animate-spin text-primary mr-2" />
          <span className="text-xs text-muted-foreground font-medium">Loading protected diagram...</span>
        </div>
      )
    }

    if (isError || !blobUrl) {
      return (
        <div className={`flex items-center justify-center p-6 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 ${className}`}>
          <ImageOff className="w-5 h-5 mr-2" />
          <span className="text-xs font-semibold">Diagram unavailable or unauthorized</span>
        </div>
      )
    }

    return <img src={blobUrl} alt={alt} className={className} />
  }

  if (fallbackUrl) {
    return <img src={fallbackUrl} alt={alt} className={className} />
  }

  return null
}
