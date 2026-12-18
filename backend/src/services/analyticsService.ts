import { AnalyticsRepository } from '../repositories/analyticsRepository';
import type { ServiceResult } from '../types/serviceResult';

const analyticsRepo = new AnalyticsRepository();

export const analyticsService = {
  async getDashboardStats(): Promise<ServiceResult<any>> {
    const data = await analyticsRepo.getDashboardStats();
    return { success: true, data };
  },

  async getSubmissionStats(input: any): Promise<ServiceResult<any>> {
    const data = await analyticsRepo.getSubmissionStats(input);
    return { success: true, data };
  },

  async getProblemStats(): Promise<ServiceResult<any>> {
    const data = await analyticsRepo.getProblemStats();
    return { success: true, data };
  },
};
