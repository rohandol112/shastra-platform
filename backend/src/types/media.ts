export interface MediaAssetRecord {
  id: string;
  storage_key: string;
  purpose: 'avatar' | 'problem_image';
  mime_type: string;
  size: number;
  owner_user_id: string;
  created_at: Date;
}
