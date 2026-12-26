import {
  FOOTNOTE_CATEGORIES,
  FOOTNOTE_SCOPES,
  type FootnoteCategory,
  type FootnoteLibraryInput,
  type FootnoteLibraryItem,
  type FootnoteScope,
  type FootnoteSort,
} from '@/lib/footnote-library-validation';
import { statementTextLimit } from './caseInput';

export type ListFootnoteLibraryParams = {
  q?: string;
  category?: FootnoteCategory | '';
  scope?: FootnoteScope | '';
  sort?: FootnoteSort;
  onlyUsed?: boolean;
  usePersonalUsage?: boolean;
};

type Fetcher = typeof fetch;

export type FootnoteLibrarySnapshot = {
  items: FootnoteLibraryItem[];
  canManageShared: boolean;
  isAuthenticated: boolean;
  fetchedAt: number;
};

class FootnoteAuthError extends Error {}

let cachedSnapshot: FootnoteLibrarySnapshot | null = null;
let inflightRequest: Promise<{ items: FootnoteLibraryItem[]; canManageShared: boolean; isAuthenticated: boolean }> | null = null;
let cacheEpoch = 0;

export function getCachedFootnoteLibrary(): FootnoteLibrarySnapshot | null {
  return cachedSnapshot;
}

export function setCachedFootnoteLibrary(next: {
  items: FootnoteLibraryItem[];
  canManageShared: boolean;
  isAuthenticated?: boolean;
}): void {
  cacheEpoch += 1;
  cachedSnapshot = {
    items: next.items,
    canManageShared: next.canManageShared,
    isAuthenticated: next.isAuthenticated ?? true,
    fetchedAt: Date.now(),
  };
}

export function clearFootnoteLibraryCache(): void {
  cacheEpoch += 1;
  cachedSnapshot = null;
  inflightRequest = null;
}

function compareDescNullableTime(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) && Number.isNaN(tb)) return b.localeCompare(a);
  if (Number.isNaN(ta)) return 1;
  if (Number.isNaN(tb)) return -1;
  return tb - ta;
}

export function formatFootnoteInsertText(
  item: Pick<FootnoteLibraryItem, 'content' | 'sourceRef'>,
  maxLength = statementTextLimit,
): string {
  const content = item.content.trim();
  if (!content) return '';
  const sourceRef = item.sourceRef.trim();
  if (!sourceRef || content.includes(sourceRef)) return content;
  const combined =
    content.endsWith('.') && !content.endsWith('..')
      ? `${content.slice(0, -1)}(${sourceRef}).`
      : `${content}(${sourceRef})`;
  return combined.length <= maxLength ? combined : content;
}

export function filterAndSortFootnotes(
  items: FootnoteLibraryItem[],
  params: ListFootnoteLibraryParams = {},
): FootnoteLibraryItem[] {
  const q = params.q?.trim().toLowerCase() ?? '';
  const category = params.category || '';
  const scope = params.scope || '';
  const sort: FootnoteSort = params.sort ?? 'popular';
  const getCount = (item: FootnoteLibraryItem) => (params.usePersonalUsage ? item.myUseCount : item.useCount);
  const getLastUsed = (item: FootnoteLibraryItem) => (params.usePersonalUsage ? item.myLastUsedAt : item.lastUsedAt);

  const filtered = items.filter(item => {
    if (scope && item.scope !== scope) return false;
    if (category && item.category !== category) return false;
    if (params.onlyUsed && getCount(item) <= 0) return false;
    if (q) {
      const inTitle = item.title.toLowerCase().includes(q);
      const inContent = item.content.toLowerCase().includes(q);
      const inSource = item.sourceRef.toLowerCase().includes(q);
      const inTags = item.tags.some(tag => tag.toLowerCase().includes(q));
      if (!inTitle && !inContent && !inSource && !inTags) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (sort === 'popular') {
      const countDiff = getCount(b) - getCount(a);
      if (countDiff !== 0) return countDiff;
      const usedDiff = compareDescNullableTime(getLastUsed(a), getLastUsed(b));
      if (usedDiff !== 0) return usedDiff;
      if (params.usePersonalUsage && b.useCount !== a.useCount) return b.useCount - a.useCount;
    } else if (sort === 'recent') {
      const usedDiff = compareDescNullableTime(getLastUsed(a), getLastUsed(b));
      if (usedDiff !== 0) return usedDiff;
    }
    const updatedDiff = compareDescNullableTime(a.updatedAt, b.updatedAt);
    if (updatedDiff !== 0) return updatedDiff;
    return b.id - a.id;
  });
}

const endpoint = '/api/litigation-costs/footnotes';
const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function isValidItem(v: unknown): v is FootnoteLibraryItem {
  if (!isRecord(v)) return false;
  return (
    Number.isSafeInteger(v.id) &&
    Number(v.id) > 0 &&
    typeof v.scope === 'string' &&
    (FOOTNOTE_SCOPES as readonly string[]).includes(v.scope) &&
    typeof v.category === 'string' &&
    (FOOTNOTE_CATEGORIES as readonly string[]).includes(v.category) &&
    typeof v.title === 'string' &&
    typeof v.content === 'string' &&
    Array.isArray(v.tags) &&
    v.tags.every(tag => typeof tag === 'string') &&
    typeof v.sourceRef === 'string' &&
    Number.isSafeInteger(v.useCount) &&
    Number(v.useCount) >= 0 &&
    (v.lastUsedAt === null || typeof v.lastUsedAt === 'string') &&
    (v.myUseCount === undefined || (Number.isSafeInteger(v.myUseCount) && Number(v.myUseCount) >= 0)) &&
    (v.myLastUsedAt === undefined || v.myLastUsedAt === null || typeof v.myLastUsedAt === 'string') &&
    typeof v.createdAt === 'string' &&
    typeof v.updatedAt === 'string' &&
    typeof v.canEdit === 'boolean'
  );
}

function normalizeItem(item: FootnoteLibraryItem): FootnoteLibraryItem {
  return {
    ...item,
    myUseCount: Number(item.myUseCount ?? 0),
    myLastUsedAt: item.myLastUsedAt ?? null,
  };
}

async function request(url: string, init: RequestInit | undefined, fetcher: Fetcher): Promise<Record<string, unknown>> {
  const response = await fetcher(url, init);
  if (response.status === 401) throw new FootnoteAuthError('로그인 후 주석 라이브러리를 사용할 수 있습니다.');
  let result: unknown = null;
  try {
    result = await response.json();
  } catch {
    if (!response.ok) throw Error('주석 라이브러리 요청을 처리하지 못했습니다.');
    throw Error('주석 라이브러리 응답의 구조가 올바르지 않습니다.');
  }
  if (!response.ok) {
    throw Error(isRecord(result) && typeof result.error === 'string' ? result.error : '주석 라이브러리 요청을 처리하지 못했습니다.');
  }
  if (!isRecord(result)) throw Error('주석 라이브러리 응답의 구조가 올바르지 않습니다.');
  return result;
}

export async function listFootnoteLibrary(
  params: ListFootnoteLibraryParams = {},
  fetcher: Fetcher = fetch,
): Promise<{ items: FootnoteLibraryItem[]; canManageShared: boolean; isAuthenticated: boolean }> {
  const search = new URLSearchParams();
  if (params.q?.trim()) search.set('q', params.q.trim());
  if (params.category) search.set('category', params.category);
  if (params.scope) search.set('scope', params.scope);
  if (params.sort) search.set('sort', params.sort);
  const queryString = search.toString();
  const url = queryString ? `${endpoint}?${queryString}` : endpoint;

  const result = await request(url, undefined, fetcher);
  if (!Array.isArray(result.items) || !result.items.every(isValidItem) || typeof result.canManageShared !== 'boolean') {
    throw Error('주석 라이브러리 목록의 구조가 올바르지 않습니다.');
  }
  return {
    items: result.items.map(normalizeItem),
    canManageShared: result.canManageShared,
    isAuthenticated: typeof result.isAuthenticated === 'boolean' ? result.isAuthenticated : true,
  };
}

export async function loadAllFootnoteLibrary(
  options: { force?: boolean } = {},
  fetcher: Fetcher = fetch,
): Promise<{ items: FootnoteLibraryItem[]; canManageShared: boolean; isAuthenticated: boolean }> {
  if (!options.force && cachedSnapshot) {
    return {
      items: cachedSnapshot.items,
      canManageShared: cachedSnapshot.canManageShared,
      isAuthenticated: cachedSnapshot.isAuthenticated,
    };
  }
  if (!options.force && inflightRequest && fetcher === fetch) {
    return inflightRequest;
  }

  const reqEpoch = cacheEpoch;
  const run = (async () => {
    try {
      const data = await listFootnoteLibrary({ sort: 'popular' }, fetcher);
      if (cacheEpoch === reqEpoch) {
        setCachedFootnoteLibrary(data);
      }
      return data;
    } catch (error) {
      if (error instanceof FootnoteAuthError && cacheEpoch === reqEpoch) {
        clearFootnoteLibraryCache();
      }
      throw error;
    }
  })();

  if (fetcher === fetch) {
    inflightRequest = run;
    const clear = () => {
      if (inflightRequest === run) {
        inflightRequest = null;
      }
    };
    run.then(clear, clear);
  }
  return run;
}

export async function createFootnoteLibraryItem(
  input: FootnoteLibraryInput,
  fetcher: Fetcher = fetch,
): Promise<{ item: FootnoteLibraryItem; message: string }> {
  const result = await request(
    endpoint,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) },
    fetcher,
  );
  if (!isValidItem(result.item)) throw Error('저장된 주석 응답의 구조가 올바르지 않습니다.');
  return {
    item: normalizeItem(result.item),
    message: typeof result.message === 'string' ? result.message : '주석 라이브러리에 저장되었습니다.',
  };
}

export async function updateFootnoteLibraryItem(
  id: number,
  input: FootnoteLibraryInput,
  fetcher: Fetcher = fetch,
): Promise<{ item: FootnoteLibraryItem; message: string }> {
  const result = await request(
    `${endpoint}/${id}`,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) },
    fetcher,
  );
  if (!isValidItem(result.item)) throw Error('수정된 주석 응답의 구조가 올바르지 않습니다.');
  return {
    item: normalizeItem(result.item),
    message: typeof result.message === 'string' ? result.message : '수정되었습니다.',
  };
}

export async function deleteFootnoteLibraryItem(
  id: number,
  fetcher: Fetcher = fetch,
): Promise<{ id: number; message: string }> {
  const result = await request(`${endpoint}/${id}`, { method: 'DELETE' }, fetcher);
  return {
    id,
    message: typeof result.message === 'string' ? result.message : '삭제되었습니다.',
  };
}

export async function recordFootnoteUse(
  id: number,
  fetcher: Fetcher = fetch,
): Promise<{ id: number; useCount: number; lastUsedAt: string | null; myUseCount: number; myLastUsedAt: string | null } | null> {
  try {
    const result = await request(`${endpoint}/${id}/use`, { method: 'POST' }, fetcher);
    if (!Number.isSafeInteger(result.id) || !Number.isSafeInteger(result.useCount)) return null;
    return {
      id: Number(result.id),
      useCount: Number(result.useCount),
      lastUsedAt: typeof result.lastUsedAt === 'string' ? result.lastUsedAt : null,
      myUseCount: Number.isSafeInteger(result.myUseCount) && Number(result.myUseCount) >= 0 ? Number(result.myUseCount) : 0,
      myLastUsedAt: typeof result.myLastUsedAt === 'string' ? result.myLastUsedAt : null,
    };
  } catch {
    return null;
  }
}
