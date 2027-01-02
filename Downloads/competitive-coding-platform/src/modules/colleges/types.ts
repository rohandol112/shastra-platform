export interface College {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  createdAt: string;
  studentCount?: number;
  staffCount?: number;
}

export interface StudentRow {
  id: string;
  uid: string | null;
  username: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface BulkImportResult {
  created: number;
  skipped: number;
  failed: number;
  total: number;
  errors: { uid: string; reason: string }[];
  loginHint: string;
}
