import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env';
import { logger } from '../utils/logger';

export type PutMediaObjectInput = {
  key: string;
  body: Uint8Array;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
};

export interface MediaStorage {
  putObject(input: PutMediaObjectInput): Promise<void>;
  getObject(key: string): Promise<{ body: Uint8Array; contentType: string; contentLength?: number }>;
  deleteObject(key: string): Promise<void>;
  objectExists(key: string): Promise<boolean>;
}

class S3MediaStorage implements MediaStorage {
  private client: S3Client;
  private bucket: string;
  private localStorageDir: string;

  constructor() {
    this.bucket = env.storageBucket;
    this.client = new S3Client({
      endpoint: env.storageEndpoint,
      region: env.storageRegion,
      forcePathStyle: env.storageForcePathStyle,
      credentials: {
        accessKeyId: env.storageAccessKeyId,
        secretAccessKey: env.storageSecretAccessKey,
      },
    });

    this.localStorageDir = path.join(process.cwd(), 'public', 'uploads');
    if (!fs.existsSync(this.localStorageDir)) {
      fs.mkdirSync(this.localStorageDir, { recursive: true });
    }
  }

  private getLocalFilePath(key: string): string {
    const sanitizedKey = key.replace(/[^a-zA-Z0-9_.-]/g, '_');
    return path.join(this.localStorageDir, sanitizedKey);
  }

  async putObject(input: PutMediaObjectInput): Promise<void> {
    try {
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: input.key,
        Body: input.body,
        ContentType: input.contentType,
      });
      await this.client.send(command);
    } catch (s3Err: any) {
      if (env.isProduction) {
        throw new Error(`Media storage unavailable: ${s3Err.message}`);
      }
      logger.warn(`S3/MinIO unreachable (${s3Err.message}). Saving to local disk fallback: ${input.key}`);
      const filePath = this.getLocalFilePath(input.key);
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      await fs.promises.writeFile(filePath, Buffer.from(input.body));
    }
  }

  async getObject(key: string): Promise<{ body: Uint8Array; contentType: string; contentLength?: number }> {
    try {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      const response = await this.client.send(command);
      if (response.Body) {
        const bytes = await response.Body.transformToByteArray();
        return {
          body: bytes,
          contentType: response.ContentType || 'image/jpeg',
          contentLength: response.ContentLength,
        };
      }
    } catch (s3Err: any) {
      if (env.isProduction) {
        throw new Error(`Media storage unavailable: ${s3Err.message}`);
      }
      // S3 failed, try local disk fallback
      const filePath = this.getLocalFilePath(key);
      if (fs.existsSync(filePath)) {
        const bytes = await fs.promises.readFile(filePath);
        const ext = path.extname(key).toLowerCase();
        const contentType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        return {
          body: new Uint8Array(bytes),
          contentType,
          contentLength: bytes.length,
        };
      }
    }

    throw new Error(`Media object not found: ${key}`);
  }

  async deleteObject(key: string): Promise<void> {
    try {
      const command = new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      await this.client.send(command);
    } catch {
      if (env.isProduction) throw new Error('Media storage unavailable');
      // Ignore
    }

    const filePath = this.getLocalFilePath(key);
    if (fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  }

  async objectExists(key: string): Promise<boolean> {
    try {
      const command = new HeadObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      await this.client.send(command);
      return true;
    } catch {
      if (env.isProduction) return false;
      const filePath = this.getLocalFilePath(key);
      return fs.existsSync(filePath);
    }
  }
}

export const mediaStorage = new S3MediaStorage();
