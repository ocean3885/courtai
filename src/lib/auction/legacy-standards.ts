import { blankEntry, type Catalog, type Entry, type TaxKind, StandardError, type Change } from './standards';

type Housing = { since: string; key: string; threshold: string; limit: string; source: string; compatible: boolean };
type Tax = { kind: TaxKind; key: string; property: boolean; revision: string };
export type ComparisonRow = {
  entry: Entry;
  source: string;
  state: 'missing' | 'same' | 'review';
  current: Entry[];
};
export type ComparisonResult = { rows: ComparisonRow[]; unavailable: string[] };
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/\s/g, '')
    .replace(/^종부세$/, '종합부동산세');

export function compareLegacy(catalog: Catalog, housing: Housing[], taxes: Tax[]): ComparisonRow[] {
  const rows: ComparisonRow[] = [];
  const sources = [
    ...housing.map((h) => ({
      entry: { ...blankEntry('housing'), key: h.key, since: h.since, threshold: h.threshold, limit: h.limit },
      source: h.source,
      compatible: h.compatible,
    })),
    ...taxes.map((t) => ({
      entry: {
        ...blankEntry(t.kind),
        key: t.key,
        classification: (t.property ? 'candidate' : 'ordinary') as Entry['classification'],
      },
      source: t.revision,
      compatible: true,
    })),
  ];
  for (const { entry, source, compatible } of sources) {
    const sameKey = (e: Entry) => e.kind === entry.kind && normalize(e.key) === normalize(entry.key);
    const current = catalog.entries.filter(sameKey);
    const exact = current.filter((e) => e.key === entry.key && (!entry.since || entry.since === e.since));
    const match =
      exact.length === 1 &&
      exact[0].threshold === entry.threshold &&
      exact[0].limit === entry.limit &&
      exact[0].classification === entry.classification;
    const duplicated = sources.filter((s) => sameKey(s.entry) && s.entry.since === entry.since).length > 1;
    let state: ComparisonRow['state'] = 'review';
    if (compatible && !duplicated) {
      if (!current.length) state = 'missing';
      else if (
        match &&
        (entry.kind === 'housing' ||
          (current.length === 1 && !exact[0].until && exact[0].since <= new Date().toISOString().slice(0, 10)))
      )
        state = 'same';
    }
    rows.push({ entry, source, state, current });
  }
  return rows;
}

export function confirmImport(change: Change, comparison: ComparisonResult) {
  const item = comparison.rows.find(
    (r) =>
      r.state === 'missing' &&
      r.source === change.legacySource &&
      r.entry.kind === change.entry.kind &&
      r.entry.key === change.entry.key,
  );
  if (
    !item ||
    change.mode !== 'add' ||
    item.entry.classification !== change.entry.classification ||
    (item.entry.kind === 'housing' &&
      (item.entry.since !== change.entry.since ||
        item.entry.limit !== change.entry.limit ||
        item.entry.threshold !== change.entry.threshold))
  )
    throw new StandardError('기존 자료가 변경되었거나 이미 등록된 항목입니다. 다시 대조하세요.', 409);
}
