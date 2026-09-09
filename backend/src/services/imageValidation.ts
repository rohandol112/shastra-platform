import { fileTypeFromBuffer } from 'file-type';
import crypto from 'crypto';

export const MAX_IMAGE_BYTES = 204800; // Exactly 200 KB
export const MAX_IMAGE_DIMENSION = 4096;
export const MAX_IMAGE_PIXELS = 16_777_216; // 16 megapixels / roughly 64 MB RGBA

export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export type ValidatedImage = {
  bytes: Uint8Array;
  mimeType: AllowedImageMime;
  extension: 'jpg' | 'png' | 'webp';
  size: number;
};

export class ImageValidationError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'ImageValidationError';
    this.code = code;
  }
}

type ImageDimensions = {
  width: number;
  height: number;
};

function hasAscii(bytes: Uint8Array, offset: number, value: string): boolean {
  if (offset < 0 || offset + value.length > bytes.length) return false;

  for (let index = 0; index < value.length; index += 1) {
    if (bytes[offset + index] !== value.charCodeAt(index)) return false;
  }

  return true;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]
  ) >>> 0;
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

function getPngDimensions(bytes: Uint8Array): ImageDimensions | null {
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || !pngSignature.every((byte, index) => bytes[index] === byte)) {
    return null;
  }

  if (!hasAscii(bytes, 12, 'IHDR')) return null;

  return {
    width: readUint32BE(bytes, 16),
    height: readUint32BE(bytes, 20),
  };
}

function isJpegStartOfFrame(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function getJpegDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) return null;

    const marker = bytes[offset];
    offset += 1;

    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }

    if (marker === 0xda || offset + 2 > bytes.length) return null;

    const segmentLength = readUint16BE(bytes, offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return null;

    if (isJpegStartOfFrame(marker)) {
      if (segmentLength < 7) return null;
      return {
        height: readUint16BE(bytes, offset + 3),
        width: readUint16BE(bytes, offset + 5),
      };
    }

    offset += segmentLength;
  }

  return null;
}

function getWebpDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 20 || !hasAscii(bytes, 0, 'RIFF') || !hasAscii(bytes, 8, 'WEBP')) {
    return null;
  }

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkType = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = readUint32LE(bytes, offset + 4);
    const dataOffset = offset + 8;

    if (chunkSize > bytes.length - dataOffset) return null;

    if (chunkType === 'VP8X' && chunkSize >= 10) {
      return {
        width: 1 + readUint24LE(bytes, dataOffset + 4),
        height: 1 + readUint24LE(bytes, dataOffset + 7),
      };
    }

    if (chunkType === 'VP8 ' && chunkSize >= 10) {
      const isKeyFrame = bytes[dataOffset] !== undefined && (bytes[dataOffset] & 0x01) === 0;
      const hasStartCode =
        bytes[dataOffset + 3] === 0x9d && bytes[dataOffset + 4] === 0x01 && bytes[dataOffset + 5] === 0x2a;
      if (isKeyFrame && hasStartCode) {
        return {
          width: readUint16LE(bytes, dataOffset + 6) & 0x3fff,
          height: readUint16LE(bytes, dataOffset + 8) & 0x3fff,
        };
      }
    }

    if (chunkType === 'VP8L' && chunkSize >= 5 && bytes[dataOffset] === 0x2f) {
      const byte2 = bytes[dataOffset + 2];
      return {
        width: 1 + (bytes[dataOffset + 1] | ((byte2 & 0x3f) << 8)),
        height: 1 + ((byte2 >>> 6) | (bytes[dataOffset + 3] << 2) | ((bytes[dataOffset + 4] & 0x0f) << 10)),
      };
    }

    offset = dataOffset + chunkSize + (chunkSize & 1);
  }

  return null;
}

function getImageDimensions(bytes: Uint8Array, mimeType: string): ImageDimensions | null {
  if (mimeType === 'image/png') return getPngDimensions(bytes);
  if (mimeType === 'image/jpeg') return getJpegDimensions(bytes);
  if (mimeType === 'image/webp') return getWebpDimensions(bytes);
  return null;
}

function validateImageDimensions(bytes: Uint8Array, mimeType: string): void {
  const dimensions = getImageDimensions(bytes, mimeType);
  if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0) {
    throw new ImageValidationError('Could not verify image dimensions', 'INVALID_IMAGE');
  }

  const pixelCount = dimensions.width * dimensions.height;
  if (
    dimensions.width > MAX_IMAGE_DIMENSION ||
    dimensions.height > MAX_IMAGE_DIMENSION ||
    pixelCount > MAX_IMAGE_PIXELS
  ) {
    throw new ImageValidationError(
      `Image dimensions (${dimensions.width}x${dimensions.height}) exceed the ${MAX_IMAGE_DIMENSION}px / ${MAX_IMAGE_PIXELS.toLocaleString()} pixel limit`,
      'IMAGE_DIMENSIONS_TOO_LARGE'
    );
  }
}

export async function validateImage(bytes: Uint8Array): Promise<ValidatedImage> {
  if (!bytes || bytes.length === 0) {
    throw new ImageValidationError('Image file is empty', 'INVALID_IMAGE');
  }

  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new ImageValidationError(
      `Image size (${(bytes.length / 1024).toFixed(1)} KB) exceeds 200 KB maximum limit`,
      'IMAGE_TOO_LARGE'
    );
  }

  // Validate real magic bytes using file-type
  const detected = await fileTypeFromBuffer(bytes);
  if (!detected) {
    throw new ImageValidationError('Could not verify image format magic bytes', 'INVALID_IMAGE');
  }

  const mimeMap: Record<string, 'jpg' | 'png' | 'webp'> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };

  const extension = mimeMap[detected.mime];
  if (!extension) {
    throw new ImageValidationError(
      `Image format '${detected.mime}' is not supported. Allowed formats: JPEG, PNG, WebP (SVG is not permitted)`,
      'INVALID_IMAGE_TYPE'
    );
  }

  validateImageDimensions(bytes, detected.mime);

  return {
    bytes,
    mimeType: detected.mime as AllowedImageMime,
    extension,
    size: bytes.length,
  };
}

export function createMediaStorageKey(input: {
  purpose: 'avatar' | 'problem_image';
  ownerUserId: string;
  extension: 'jpg' | 'png' | 'webp';
}): string {
  const uuid = crypto.randomUUID();
  if (input.purpose === 'avatar') {
    return `avatars/${input.ownerUserId}/${uuid}.${input.extension}`;
  }
  return `problem-images/${uuid}.${input.extension}`;
}
