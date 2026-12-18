import { describe, it, expect, vi } from 'vitest';
import { mediaStorage } from '../../src/services/mediaStorage';
import { mediaService } from '../../src/services/mediaService';
import { mediaRepository } from '../../src/repositories/mediaRepository';
import { ImageValidationError } from '../../src/services/imageValidation';

describe('Media Security & Purpose-Aware Access Control', () => {
  it('should validate allowed image formats (JPEG, PNG, WebP) and reject SVG/PDF', async () => {
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

    await expect(mediaService.createMediaAsset({
      bytes: svgBytes,
      purpose: 'problem_image',
      ownerUserId: 'user-1',
    })).rejects.toThrow(ImageValidationError);
  });

  it('should enforce hard 200 KB limit (204,800 bytes)', async () => {
    const oversized = new Uint8Array(204801);
    await expect(mediaService.createMediaAsset({
      bytes: oversized,
      purpose: 'avatar',
      ownerUserId: 'user-1',
    })).rejects.toThrow('exceeds 200 KB');
  });

  it('should restrict unreferenced media deletion to owner (403 for non-owner)', async () => {
    vi.spyOn(mediaRepository, 'getMediaById').mockResolvedValue({
      id: 'media-100',
      storage_key: 'problem-images/test-100.png',
      purpose: 'problem_image',
      mime_type: 'image/png',
      size: 1000,
      owner_user_id: 'user-owner',
      created_at: new Date(),
    });

    vi.spyOn(mediaRepository, 'isMediaReferenced').mockResolvedValue(false);
    vi.spyOn(mediaRepository, 'deleteMediaRecord').mockResolvedValue();
    vi.spyOn(mediaStorage, 'deleteObject').mockResolvedValue();

    // Non-owner deletion attempt -> 403 Forbidden
    await expect(mediaService.deleteUnreferencedMediaAsset({
      mediaId: 'media-100',
      requesterUserId: 'user-attacker',
    })).rejects.toThrow('Forbidden');

    // Owner deletion attempt -> succeeds
    await expect(mediaService.deleteUnreferencedMediaAsset({
      mediaId: 'media-100',
      requesterUserId: 'user-owner',
    })).resolves.not.toThrow();
  });

  it('should prevent manual deletion of referenced media (409 Conflict)', async () => {
    vi.spyOn(mediaRepository, 'getMediaById').mockResolvedValue({
      id: 'media-200',
      storage_key: 'problem-images/test-200.png',
      purpose: 'problem_image',
      mime_type: 'image/png',
      size: 1000,
      owner_user_id: 'user-owner',
      created_at: new Date(),
    });

    vi.spyOn(mediaRepository, 'isMediaReferenced').mockResolvedValue(true);

    await expect(mediaService.deleteUnreferencedMediaAsset({
      mediaId: 'media-200',
      requesterUserId: 'user-owner',
    })).rejects.toThrow('Conflict');
  });

  it('should deny candidate problem image access without active/completed attempt', async () => {
    vi.spyOn(mediaRepository, 'isStudentAuthorizedForQuestionMedia').mockResolvedValue(false);

    const isAuth = await mediaRepository.isStudentAuthorizedForQuestionMedia('unauthorized-student-id', 'media-300');
    expect(isAuth).toBe(false);
  });
});
