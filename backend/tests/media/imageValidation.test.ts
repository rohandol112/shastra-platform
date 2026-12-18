import { describe, it, expect } from 'vitest';
import { validateImage, createMediaStorageKey, ImageValidationError } from '../../src/services/imageValidation';

describe('Image Validation & Key Security', () => {
  it('should reject empty image input', async () => {
    await expect(validateImage(new Uint8Array(0))).rejects.toThrow(ImageValidationError);
  });

  it('should reject images larger than 200 KB (204800 bytes)', async () => {
    const oversized = new Uint8Array(204801);
    await expect(validateImage(oversized)).rejects.toThrow('exceeds 200 KB');
  });

  it('should generate secure server-side random storage keys without exposing client filename', () => {
    const key1 = createMediaStorageKey({
      purpose: 'problem_image',
      ownerUserId: 'user-123',
      extension: 'png',
    });

    const key2 = createMediaStorageKey({
      purpose: 'avatar',
      ownerUserId: 'user-123',
      extension: 'webp',
    });

    expect(key1).toMatch(/^problem-images\/[a-f0-9-]+\.png$/);
    expect(key2).toMatch(/^avatars\/user-123\/[a-f0-9-]+\.webp$/);
    expect(key1).not.toEqual(key2);
  });
});
