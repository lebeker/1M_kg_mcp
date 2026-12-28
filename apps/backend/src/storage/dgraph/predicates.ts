// Reversible, safe DQL identifiers even for punctuation and non-ASCII types.
export function predicate(type: string) {
  return 'rel_' + Buffer.from(type, 'utf8').toString('hex');
}
