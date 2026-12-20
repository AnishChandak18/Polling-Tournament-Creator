/**
 * How other members are shown to each other. Built only from public profile
 * fields (name, username), never from email, which stays private to its owner.
 */
export type PublicProfile = {
  name?: string | null;
  username?: string | null;
};

export function publicDisplayName(user: PublicProfile, fallback = "Player"): string {
  const name = user.name?.trim();
  if (name) return name;
  const username = user.username?.trim();
  if (username) return `@${username}`;
  return fallback;
}

/** Secondary line under a display name: the @handle, only when the name is shown above it. */
export function publicHandleLine(user: PublicProfile): string | null {
  const name = user.name?.trim();
  const username = user.username?.trim();
  return name && username ? `@${username}` : null;
}

export function publicInitial(user: PublicProfile): string {
  const source = user.name?.trim() || user.username?.trim() || "?";
  return source.slice(0, 1).toUpperCase();
}
