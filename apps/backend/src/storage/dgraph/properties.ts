import { isDate, type Properties } from '../../models/properties';

type Fields = Record<string, unknown>;
export const graphFields = ['schema', 'app', 'app_url'];
export const nodeFields = ['level','size','weight','x','y','z','ring','style','link',
  'cited_by','cited_by_source','cited_by_at','desc_rev'];
const numeric = new Set(['level','size','weight','x','y','z','ring','cited_by','desc_rev']);
const integer = new Set(['ring','cited_by','desc_rev']);

export function selection(fields: string[]) {
  return fields.map(key => 'kg.' + key).join(' ') +
    ' kg.extra { kg.key kg.text kg.number kg.flag kg.date kg.json }';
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
    if (isDate(value)) {
      extra.push({ 'dgraph.type': 'Property', 'kg.key': key, 'kg.date': value.$date });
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

// Dgraph returns calendar dates as UTC timestamps.
function readDate(value: string) {
  return { $date: value.slice(0, 10) };
}

export function decode(row: Fields, fields: string[]): Properties {
  const entries = fields.filter(key => 'kg.' + key in row).map(key => [key, row['kg.' + key]]);
  for (const item of (row['kg.extra'] as Fields[] ?? [])) {
    entries.push([item['kg.key'], typeof item['kg.date'] === 'string' ? readDate(item['kg.date'])
      : item['kg.text'] ?? item['kg.number'] ?? item['kg.flag']
      ?? JSON.parse(item['kg.json'] as string)]);
  }
  return Object.fromEntries(entries);
}

// Dgraph infers dates for string facets such as "0001" and "2024-01-02".
// A year ends the string or precedes a hyphen. Leave longer digit runs intact.
export function facetText(value: string) {
  return /^(?:~|\d{4}(?:$|-))/.test(value) ? '~' + value : value;
}

export function readText(value: string) {
  return value.startsWith('~') ? value.slice(1) : value;
}

export function facets(key: string, properties: Properties) {
  return Object.fromEntries(Object.entries(properties).map(([name, value]) => {
    const complex = typeof value === 'object';
    const suffix = /^[a-zA-Z][a-zA-Z0-9_]*$/.test(name) ? name : '_' + Buffer.from(name).toString('hex');
    if (isDate(value)) return [key + '|date_' + suffix, value.$date];
    const encoded = typeof value === 'string' ? facetText(value) : complex ? JSON.stringify(value) : value;
    return [key + (complex ? '|json_' : '|prop_') + suffix, encoded];
  }));
}

export function edgeProperties(key: string, target: Fields): Properties {
  const entries = [];
  for (const [field, value] of Object.entries(target)) {
    if (!field.startsWith(key + '|')) continue;
    const match = /^(prop|json|date)_(.*)$/.exec(field.slice(key.length + 1));
    if (!match) continue;
    const [, kind, suffix] = match;
    const name = suffix.startsWith('_') ? Buffer.from(suffix.slice(1), 'hex').toString() : suffix;
    const decoded = typeof value !== 'string' ? value : kind === 'date' ? readDate(value)
      : kind === 'json' ? JSON.parse(value) : readText(value);
    entries.push([name, decoded]);
  }
  return Object.fromEntries(entries);
}
