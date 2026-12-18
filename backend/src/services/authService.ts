import bcrypt from 'bcrypt';
import { sign } from 'hono/jwt';
import { env } from '../config/env';
import userRepository from '../repositories/userRepository';
import { errorCodes, errorMessages } from '../constants/messages';
import { parseInput } from './../validations/authMappers';
import { loginSchema, registerSchema, changePasswordSchema } from '../validations/authValidation';
import { fail, ok, type ServiceResult } from '../types/serviceResult';

const BCRYPT_ROUNDS = 10;

function detectIdentifier(identifier: string): { key: 'email' | 'username' | 'phone'; value: string } {
  const value = identifier.trim();
  if (value.includes('@')) return { key: 'email', value: value.toLowerCase() };
  if (/^\+?[0-9][0-9\s-]{4,}$/.test(value)) return { key: 'phone', value: value.replace(/[\s-]/g, '') };
  return { key: 'username', value: value.toLowerCase() };
}

interface DbUser {
  id: string;
  email: string | null;
  username: string;
  phone: string | null;
  passwordHash: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
  isActive: boolean;
  isVerified: boolean;
  collegeId?: string | null;
  uid?: string | null;
}

function publicUser(user: DbUser) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    phone: user.phone,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    isActive: user.isActive,
    isVerified: user.isVerified,
    collegeId: user.collegeId ?? null,
    uid: user.uid ?? null,
  };
}

async function issueToken(user: DbUser): Promise<string> {
  return sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      // Staff endpoints scope student management by the caller's college.
      collegeId: user.collegeId ?? null,
      exp: Math.floor(Date.now() / 1000) + env.jwtExpiresInSeconds,
    },
    env.jwtSecret
  );
}

async function loginWith(input: unknown, requireAdmin: boolean): Promise<ServiceResult<unknown>> {
  const parsed = parseInput(loginSchema, input);
  if (!parsed.ok) return parsed.result;
  const data = parsed.data;

  let key: 'email' | 'username' | 'phone';
  let value: string;
  if (data.identifier) {
    ({ key, value } = detectIdentifier(data.identifier));
  } else if (data.email) {
    key = 'email';
    value = data.email.toLowerCase();
  } else if (data.username) {
    key = 'username';
    value = data.username.toLowerCase();
  } else {
    key = 'phone';
    value = data.phone!;
  }

  const user = (await userRepository.findByCredentials(key, value)) as DbUser | null;
  if (!user || !user.passwordHash) {
    return fail(errorCodes.invalidCredentials, errorMessages[errorCodes.invalidCredentials]);
  }

  const passwordOk = await bcrypt.compare(data.password, user.passwordHash);
  if (!passwordOk) {
    return fail(errorCodes.invalidCredentials, errorMessages[errorCodes.invalidCredentials]);
  }

  if (!user.isActive) {
    return fail(errorCodes.accountDisabled, errorMessages[errorCodes.accountDisabled]);
  }

  if (requireAdmin && user.role !== 'ADMIN' && user.role !== 'MODERATOR' && user.role !== 'SUPER_ADMIN') {
    return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);
  }

  await userRepository.update(user.id, { lastLoginAt: new Date() });

  const token = await issueToken(user);
  return ok({ token, user: publicUser(user) });
}

export const authService = {
  loginAdmin(input: unknown) {
    return loginWith(input, true);
  },

  loginPortal(input: unknown) {
    return loginWith(input, false);
  },

  async registerPortal(input: unknown): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(registerSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const emailExists = await userRepository.findByCredentials('email', data.email);
    if (emailExists) return fail(errorCodes.emailTaken, errorMessages[errorCodes.emailTaken]);

    // Derive a username from the email when the client didn't send one.
    let username = data.username;
    if (!username) {
      const base = data.email.split('@')[0].replace(/[^a-z0-9]/gi, '').toLowerCase() || 'user';
      username = base;
      let attempt = 0;
      while (await userRepository.findByCredentials('username', username)) {
        attempt += 1;
        username = `${base}${Math.floor(1000 + Math.random() * 9000)}`;
        if (attempt > 5) {
          username = `${base}${Date.now().toString().slice(-6)}`;
          break;
        }
      }
    } else {
      const usernameExists = await userRepository.findByCredentials('username', username);
      if (usernameExists) return fail(errorCodes.usernameTaken, errorMessages[errorCodes.usernameTaken]);
    }

    if (data.phone) {
      const phoneExists = await userRepository.findByCredentials('phone', data.phone);
      if (phoneExists) return fail(errorCodes.phoneTaken, errorMessages[errorCodes.phoneTaken]);
    }

    const passwordHash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);

    const user = (await userRepository.create({
      email: data.email,
      username,
      passwordHash,
      firstName: data.firstName ?? null,
      lastName: data.lastName ?? null,
      phone: data.phone ?? null,
      role: 'USER',
      isActive: true,
    })) as DbUser;

    const token = await issueToken(user);
    return ok({ token, user: publicUser(user) });
  },

  async getProfile(userId: string): Promise<ServiceResult<unknown>> {
    const user = await userRepository.findById(userId);
    if (!user) return fail(errorCodes.userNotFound, errorMessages[errorCodes.userNotFound]);
    return ok(user);
  },

  async changePassword(userId: string, input: unknown): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(changePasswordSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const user = (await userRepository.findByCredentials('id', userId)) as DbUser | null;
    if (!user || !user.passwordHash) {
      return fail(errorCodes.userNotFound, errorMessages[errorCodes.userNotFound]);
    }

    const oldOk = await bcrypt.compare(data.oldPassword, user.passwordHash);
    if (!oldOk) return fail(errorCodes.passwordMismatch, errorMessages[errorCodes.passwordMismatch]);

    const passwordHash = await bcrypt.hash(data.newPassword, BCRYPT_ROUNDS);
    await userRepository.update(userId, { passwordHash });

    return ok(undefined, 'Password changed successfully.');
  },
};
