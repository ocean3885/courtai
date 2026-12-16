import type { DbQuery } from '../db';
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

export async function legacyComparison(run: DbQuery, catalog: Catalog, lock = false): Promise<ComparisonResult> {
  const tables = (
    await run<{
      housing: boolean;
      taxes: boolean;
    }>(`SELECT to_regclass('housing_lease_priority_rules') IS NOT NULL AS housing,
 to_regclass('auction_tax_items') IS NOT NULL AS taxes`)
  ).rows[0];
  const unavailable: string[] = [];
  if (!tables.housing) unavailable.push('주택');
  if (!tables.taxes) unavailable.push('세목');
  const suffix = lock ? ' FOR SHARE' : '';
  const housing = tables.housing
    ? (
        await run<Housing>(
          `SELECT effective_from::text AS since,region_no::text AS key,
 deposit_limit_krw::text AS threshold,priority_limit_krw::text AS "limit",source_file AS source,
 (housing_value_cap_ratio=0.5 AND combine_household_deposits AND prorate_if_over_cap) AS compatible
 FROM housing_lease_priority_rules ORDER BY effective_from,region_no` + suffix,
        )
      ).rows
    : [];
  const taxes = tables.taxes
    ? (
        await run<Tax>(
          'SELECT kind,item AS key,property,revision FROM auction_tax_items WHERE active ORDER BY kind,item' + suffix,
        )
      ).rows
    : [];
  return { rows: compareLegacy(catalog, housing, taxes), unavailable };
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
