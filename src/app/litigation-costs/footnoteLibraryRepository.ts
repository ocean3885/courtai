import {
  FOOTNOTE_CATEGORIES,
  FOOTNOTE_SCOPES,
  type FootnoteCategory,
  type FootnoteLibraryInput,
  type FootnoteLibraryItem,
  type FootnoteScope,
  type FootnoteSort,
} from '@/lib/footnote-library-validation';

export type ListFootnoteLibraryParams = {
  q?: string;
  category?: FootnoteCategory | '';
  scope?: FootnoteScope | '';
  sort?: FootnoteSort;
};

type Fetcher = typeof fetch;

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
    typeof v.createdAt === 'string' &&
    typeof v.updatedAt === 'string' &&
    typeof v.canEdit === 'boolean'
  );
}

async function request(url: string, init: RequestInit | undefined, fetcher: Fetcher): Promise<Record<string, unknown>> {
  const response = await fetcher(url, init);
  if (response.status === 401) throw Error('로그인 후 주석 라이브러리를 사용할 수 있습니다.');
  const result: unknown = await response.json();
  if (!response.ok) {
    throw Error(isRecord(result) && typeof result.error === 'string' ? result.error : '주석 라이브러리 요청을 처리하지 못했습니다.');
  }
  if (!isRecord(result)) throw Error('주석 라이브러리 응답의 구조가 올바르지 않습니다.');
  return result;
}

export async function listFootnoteLibrary(
  params: ListFootnoteLibraryParams = {},
  fetcher: Fetcher = fetch,
): Promise<{ items: FootnoteLibraryItem[]; canManageShared: boolean }> {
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
  return { items: result.items, canManageShared: result.canManageShared };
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
    item: result.item,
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
    item: result.item,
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
): Promise<{ id: number; useCount: number; lastUsedAt: string | null } | null> {
  try {
    const result = await request(`${endpoint}/${id}/use`, { method: 'POST' }, fetcher);
    if (!Number.isSafeInteger(result.id) || !Number.isSafeInteger(result.useCount)) return null;
    return {
      id: Number(result.id),
      useCount: Number(result.useCount),
      lastUsedAt: typeof result.lastUsedAt === 'string' ? result.lastUsedAt : null,
    };
  } catch {
    return null;
  }
}
