import { API_ORIGIN, request, requestBlob } from "@/lib/api";

interface UploadedMedia {
  mediaId: string;
  mimeType: string;
  size: number;
}

function upload(path: string, file: File) {
  const body = new FormData();
  body.append("file", file);
  return request<UploadedMedia>(path, { method: "POST", body });
}

export const mediaApi = {
  url(mediaId?: string | null) {
    if (!mediaId) return "";
    if (/^(https?:\/\/|\/)/.test(mediaId)) return mediaId;
    return `${API_ORIGIN}/api/media/${mediaId}`;
  },

  async fetchProtectedImage(mediaId: string) {
    return URL.createObjectURL(await requestBlob(`/media/${mediaId}`));
  },
};

export const uploadApi = {
  uploadAvatar: (file: File) => upload("/media/avatar", file),
  uploadProblemImage: (file: File) => upload("/media/problem-image", file),
};
