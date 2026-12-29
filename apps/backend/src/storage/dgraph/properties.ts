import type { NodeRecord } from '../../models/node';

type Properties = NodeRecord['properties'];
type Fields = Record<string, unknown>;
export const graphFields = ['schema', 'app', 'app_url'];
export const nodeFields = ['level','size','weight','x','y','z','ring','style','link',
  'cited_by','cited_by_source','cited_by_at','desc_rev'];
const numeric = new Set(['level','size','weight','x','y','z','ring','cited_by','desc_rev']);
const integer = new Set(['ring','cited_by','desc_rev']);

export function selection(fields: string[]) {
  return fields.map(key => 'kg.' + key).join(' ') +
    ' kg.extra { kg.key kg.text kg.number kg.flag kg.json }';
}

export function encode(properties: Properties, fields: string[]) {
  const predicates: Fields = {};
  const extra = [];
  for (const [key, value] of Object.entries(properties)) {
    if (fields.includes(key) && typeof value === (numeric.has(key) ? 'number' : 'string')
      && (!integer.has(key) || Number.isSafeInteger(value))) {
      predicates['kg.' + key] = value;
      continue;
    }
    const field = typeof value === 'string' ? 'kg.text' : typeof value === 'number' ? 'kg.number'
      : typeof value === 'boolean' ? 'kg.flag' : 'kg.json';
    extra.push({ 'dgraph.type': 'Property', 'kg.key': key,
      [field]: field === 'kg.json' ? JSON.stringify(value) : value });
  }
  if (extra.length) predicates['kg.extra'] = extra;
  return predicates;
}

export function decode(row: Fields, fields: string[]): Properties {
  const entries = fields.filter(key => 'kg.' + key in row).map(key => [key, row['kg.' + key]]);
  for (const item of (row['kg.extra'] as Fields[] ?? [])) {
    entries.push([item['kg.key'], item['kg.text'] ?? item['kg.number'] ?? item['kg.flag']
      ?? JSON.parse(item['kg.json'] as string)]);
  }
  return Object.fromEntries(entries);
}

export function facets(key: string, properties: Properties) {
  return Object.fromEntries(Object.entries(properties).map(([name, value]) => {
    const complex = typeof value === 'object';
    const suffix = /^[a-zA-Z][a-zA-Z0-9_]*$/.test(name) ? name : '_' + Buffer.from(name).toString('hex');
    return [key + (complex ? '|json_' : '|prop_') + suffix, complex ? JSON.stringify(value) : value];
  }));
}

export function edgeProperties(key: string, target: Fields): Properties {
  const entries = [];
  for (const [field, value] of Object.entries(target)) {
    const complex = field.startsWith(key + '|json_');
    if (!complex && !field.startsWith(key + '|prop_')) continue;
    const suffix = field.slice(key.length + 6);
    const name = suffix.startsWith('_') ? Buffer.from(suffix.slice(1), 'hex').toString() : suffix;
    entries.push([name, complex ? JSON.parse(value as string) : value]);
  }
  return Object.fromEntries(entries);
}
