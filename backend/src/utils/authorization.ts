export interface AuthorizationUser {
  id: string;
  role: string;
  collegeId?: string | null;
}

export const GLOBAL_ADMIN_ROLES = new Set(['ADMIN', 'MODERATOR', 'SUPER_ADMIN']);

export function isGlobalAdmin(user: AuthorizationUser | null | undefined): boolean {
  return Boolean(user && GLOBAL_ADMIN_ROLES.has(user.role));
}

/**
 * Global problems are intentionally shared. College-owned resources, however,
 * may only be managed by staff from that same college (or a platform admin).
 */
export function canManageCollegeResource(
  user: AuthorizationUser | null | undefined,
  resourceCollegeId: string | null | undefined
): boolean {
  if (!user) return false;
  if (isGlobalAdmin(user)) return true;
  if (resourceCollegeId == null) return true;
  return Boolean(user.collegeId && user.collegeId === resourceCollegeId);
}

/**
 * Contests do not store a college directly; their creator is the tenant
 * boundary. A college staff member may manage only contests created inside
 * their college. A null creator college is platform-owned and is admin-only.
 */
export function canManageOwnedResource(
  user: AuthorizationUser | null | undefined,
  ownerCollegeId: string | null | undefined
): boolean {
  if (!user) return false;
  if (isGlobalAdmin(user)) return true;
  return Boolean(ownerCollegeId && user.collegeId && ownerCollegeId === user.collegeId);
}

export function canSubmitToParticipation(participation: {
  isFinished?: boolean | null;
  isDisqualified?: boolean | null;
} | null | undefined): boolean {
  return Boolean(participation && !participation.isFinished && !participation.isDisqualified);
}
