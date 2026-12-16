export const playerNameKey = (name: string) => name.trim().toLowerCase();

export function targetForPlayer(scores: Record<string, number>, name: string) {
  // Exact keys preserve distinct handicaps for older matches with colliding names.
  if (Object.prototype.hasOwnProperty.call(scores, name)) return scores[name];
  const key = playerNameKey(name);
  const matches = Object.keys(scores).filter(
    (candidate) => playerNameKey(candidate) === key,
  );
  return matches.length === 1 ? scores[matches[0]] : undefined;
}
