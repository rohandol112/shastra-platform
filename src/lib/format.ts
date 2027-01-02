export function formatRuntime(timeMs?: number | null): string {
  if (timeMs === undefined || timeMs === null) return "—";
  return `${Math.round(timeMs)} ms`;
}

export function formatMemory(memoryKb?: number | null): string {
  if (memoryKb === undefined || memoryKb === null) return "—";
  if (memoryKb >= 1024) return `${(memoryKb / 1024).toFixed(1)} MB`;
  return `${memoryKb} KB`;
}

export function displayName(user: {
  firstName?: string | null;
  lastName?: string | null;
  username?: string;
}): string {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
  return name || user.username || "User";
}
