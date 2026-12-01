export const relationKey = (owner: string, debtor: string) => JSON.stringify([owner, debtor]);

export function indexRelationLines<T extends { owner: string; debtor: string }>(lines: T[]): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const line of lines) {
    const key = relationKey(line.owner, line.debtor);
    const group = index.get(key);
    if (group) group.push(line); else index.set(key, [line]);
  }
  return index;
}
