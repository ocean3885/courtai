export type SavedCase = {
  id: number;
  title: string;
  court: string;
  version: string;
  editor?: string;
  distribution_date?: string | null;
  updated_at: string;
};

export type SavedCaseSort = 'updated' | 'dateDesc' | 'dateAsc';

export const UNSET_DISTRIBUTION_DATE = '__unset__';

export type DistributionDateOption = {
  value: string;
  count: number;
};

export function collectDistributionDateOptions(items: readonly SavedCase[]): {
  dates: DistributionDateOption[];
  unsetCount: number;
} {
  const counts = new Map<string, number>();
  let unsetCount = 0;

  for (const item of items) {
    const date = (item.distribution_date ?? '').trim();
    if (!date) {
      unsetCount += 1;
    } else {
      counts.set(date, (counts.get(date) ?? 0) + 1);
    }
  }

  const dates = Array.from(counts.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([value, count]) => ({ value, count }));

  return { dates, unsetCount };
}

export function filterAndSortSavedCases(
  items: readonly SavedCase[],
  options: {
    search?: string;
    distributionDate?: string;
    sort?: SavedCaseSort;
  },
): SavedCase[] {
  const q = (options.search ?? '').trim().toLowerCase();
  const dateFilter = options.distributionDate ?? '';
  const sort: SavedCaseSort = options.sort ?? 'updated';

  const filtered = items.filter((item) => {
    const itemDate = (item.distribution_date ?? '').trim();
    if (dateFilter === UNSET_DISTRIBUTION_DATE) {
      if (itemDate) return false;
    } else if (dateFilter) {
      if (itemDate !== dateFilter) return false;
    }

    if (!q) return true;
    return [item.title, item.court, itemDate].join(' ').toLowerCase().includes(q);
  });

  if (sort === 'updated') return filtered;

  return [...filtered].sort((a, b) => {
    const da = (a.distribution_date ?? '').trim();
    const db = (b.distribution_date ?? '').trim();
    if (!da && !db) return 0;
    if (!da) return 1;
    if (!db) return -1;
    return sort === 'dateDesc' ? db.localeCompare(da) : da.localeCompare(db);
  });
}
