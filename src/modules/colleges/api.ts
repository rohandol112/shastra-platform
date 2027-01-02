import { type Pagination, request } from "@/lib/api";
import type {
  BulkImportResult,
  College,
  CreateStaffPayload,
  StudentRow,
} from "@/modules/colleges/types";

export const collegesApi = {
  create(data: { name: string; code: string }) {
    return request<College>("/dashboard/colleges", { method: "POST", body: data });
  },

  createStaff(collegeId: string, data: CreateStaffPayload) {
    return request(`/dashboard/colleges/${collegeId}/staff`, { method: "POST", body: data });
  },

  list() {
    return request<{ colleges: College[] }>("/dashboard/colleges");
  },

  bulkStudents(data: {
    collegeId?: string;
    password: string;
    students: {
      uid: string;
      firstName?: string;
      lastName?: string;
      email?: string;
      phone?: string;
    }[];
  }) {
    return request<BulkImportResult>("/dashboard/colleges/students/bulk", {
      method: "POST",
      body: data,
    });
  },

  students(params: { page?: number; limit?: number; collegeId?: string; search?: string } = {}) {
    return request<{ students: StudentRow[]; pagination: Pagination }>(
      "/dashboard/colleges/students",
      {
        query: params,
      },
    );
  },
};
