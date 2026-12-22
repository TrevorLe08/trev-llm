// Filter tags clicked through include → exclude → clear (Usage, a provider's models).
export type TagState = 'in' | 'out';
export type TagStates = Record<string, TagState>;

export function cycleTag(tags: TagStates, tag: string): TagStates {
  const { [tag]: was, ...rest } = tags;
  return was === 'out' ? rest : { ...rest, [tag]: was === 'in' ? 'out' : 'in' };
}

// Every included tag holds and no excluded one does.
export const fitsTags = (tags: TagStates, has: (tag: string) => boolean) => Object.entries(tags).every(([tag, s]) => has(tag) === (s === 'in'));
