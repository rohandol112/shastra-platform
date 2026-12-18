import { ZodError } from 'zod';
import userRepository from '../repositories/userRepository';
import portalUserRepository from '../repositories/portalUserRepository';
import { errorCodes, errorMessages } from '../constants/messages';
import { zodErrorResult } from '../validations/authMappers';
import { listUsersQuerySchema, updateUserSchema, resetPasswordSchema } from '../validations/userValidation';
import type { ServiceResult } from '../types/serviceResult';
import bcrypt from 'bcrypt';

export const userService = {
  // Admin Methods
  async getUsers(input: unknown): Promise<ServiceResult<any>> {
    try {
      const q = listUsersQuerySchema.parse(input);
      const data = await userRepository.findMany(q);
      return { success: true, data };
    } catch (err) {
      if (err instanceof ZodError) return zodErrorResult(err);
      throw err;
    }
  },

  async getUser(userId: string): Promise<ServiceResult<any>> {
    const data = await userRepository.findById(userId);
    if (!data) return { success: false, message: 'User not found', code: 'USER_NOT_FOUND' };
    return { success: true, data };
  },

  async updateUser(userId: string, input: unknown, currentUserId: string): Promise<ServiceResult<any>> {
    try {
      const updates = updateUserSchema.parse(input);
      const user = await userRepository.findById(userId);
      if (!user) return { success: false, message: 'User not found', code: 'USER_NOT_FOUND' };

      const allowedUpdates: any = {};
      if (updates.firstName !== undefined) allowedUpdates.firstName = updates.firstName;
      if (updates.lastName !== undefined) allowedUpdates.lastName = updates.lastName;
      if (updates.username !== undefined) allowedUpdates.username = updates.username;
      if (updates.isVerified !== undefined) allowedUpdates.isVerified = updates.isVerified;

      const data = await userRepository.update(userId, allowedUpdates);
      return { success: true, data };
    } catch (err) {
      if (err instanceof ZodError) return zodErrorResult(err);
      throw err;
    }
  },

  async updateUserRole(userId: string, role: string, currentUserId: string): Promise<ServiceResult<any>> {
    const user = await userRepository.findById(userId);
    if (!user) return { success: false, message: 'User not found', code: 'USER_NOT_FOUND' };
    if (userId === currentUserId) return { success: false, message: 'Cannot update own role', code: 'FORBIDDEN' };
    
    const validRoles = ['USER', 'ADMIN', 'MODERATOR', 'COLLEGE_ADMIN', 'TEACHER'];
    if (!validRoles.includes(role)) return { success: false, message: 'Invalid role', code: 'VALIDATION_ERROR' };

    const data = await userRepository.updateRole(userId, role);
    return { success: true, data };
  },

  async activateUser(userId: string, currentUserId: string): Promise<ServiceResult<any>> {
    const user = await userRepository.findById(userId);
    if (!user) return { success: false, message: 'User not found', code: 'USER_NOT_FOUND' };
    const data = await userRepository.updateStatus(userId, true);
    return { success: true, data };
  },

  async deactivateUser(userId: string, currentUserId: string): Promise<ServiceResult<any>> {
    const user = await userRepository.findById(userId);
    if (!user) return { success: false, message: 'User not found', code: 'USER_NOT_FOUND' };
    if (userId === currentUserId) return { success: false, message: 'Cannot deactivate self', code: 'FORBIDDEN' };
    const data = await userRepository.updateStatus(userId, false);
    return { success: true, data };
  },

  async deleteUser(userId: string, currentUserId: string): Promise<ServiceResult<any>> {
    const user = await userRepository.findById(userId);
    if (!user) return { success: false, message: 'User not found', code: 'USER_NOT_FOUND' };
    if (userId === currentUserId) return { success: false, message: 'Cannot delete self', code: 'FORBIDDEN' };
    await userRepository.deleteById(userId);
    return { success: true, data: { deleted: true } };
  },

  async adminResetPassword(userId: string, input: unknown): Promise<ServiceResult<any>> {
    try {
      const { password } = resetPasswordSchema.parse(input);
      const user = await userRepository.findById(userId);
      if (!user) return { success: false, message: 'User not found', code: 'USER_NOT_FOUND' };
      
      const passwordHash = await bcrypt.hash(password, 12);
      await userRepository.update(userId, { passwordHash });
      return { success: true, data: { success: true } };
    } catch (err) {
      if (err instanceof ZodError) return zodErrorResult(err);
      throw err;
    }
  },

  // Portal Methods
  async getPublicProfile(username: string): Promise<ServiceResult<any>> {
    const data = await portalUserRepository.getPublicProfile(username);
    if (!data) return { success: false, message: 'User not found', code: 'USER_NOT_FOUND' };
    return { success: true, data };
  },

  async getGlobalLeaderboard(input: unknown): Promise<ServiceResult<any>> {
    const data = await portalUserRepository.getGlobalLeaderboard(input);
    return { success: true, data };
  },

  async getCurrentUserProfile(userId: string): Promise<ServiceResult<any>> {
    const data = await portalUserRepository.getCurrentUserProfile(userId);
    if (!data) return { success: false, message: 'User not found', code: 'USER_NOT_FOUND' };
    return { success: true, data };
  },

  async updateProfile(userId: string, input: unknown): Promise<ServiceResult<any>> {
    const data = await portalUserRepository.updateProfile(userId, input);
    return { success: true, data };
  },

  async getActivity(userId: string, monthsRaw: string | undefined): Promise<ServiceResult<any>> {
    const months = Math.min(24, Math.max(1, parseInt(monthsRaw || '12', 10) || 12));
    const activity = await portalUserRepository.getActivityCalendar(userId, months);
    return { success: true, data: { activity } };
  },

  async getRank(userId: string): Promise<ServiceResult<any>> {
    const data = await portalUserRepository.getUserRank(userId);
    return { success: true, data };
  },
};
