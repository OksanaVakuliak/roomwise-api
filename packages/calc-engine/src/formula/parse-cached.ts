import { type ParseResult, parse } from './parse';

const MAX_ENTRIES = 1000;

const parsed = new Map<string, ParseResult>();

export function parseCached(source: string): ParseResult {
  const known = parsed.get(source);
  if (known !== undefined) {
    return known;
  }
  const result = parse(source);
  if (parsed.size >= MAX_ENTRIES) {
    parsed.clear();
  }
  parsed.set(source, result);
  return result;
}
