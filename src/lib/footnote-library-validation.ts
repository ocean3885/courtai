import { statementTextLimit } from '@/app/litigation-costs/caseInput';

export const FOOTNOTE_CATEGORIES = [
  '변호사보수',
  '인지대·송달료',
  '다수당사자·안분',
  '본소·반소',
  '항소·상고',
  '감액·특수사례',
  '기타',
] as const;

export const FOOTNOTE_SCOPES = ['personal', 'shared'] as const;
export const FOOTNOTE_SORTS = ['popular', 'recent', 'latest'] as const;

export type FootnoteCategory = (typeof FOOTNOTE_CATEGORIES)[number];
export type FootnoteScope = (typeof FOOTNOTE_SCOPES)[number];
export type FootnoteSort = (typeof FOOTNOTE_SORTS)[number];

export const FOOTNOTE_TITLE_LIMIT = 120;
export const FOOTNOTE_SOURCE_REF_LIMIT = 200;
export const FOOTNOTE_TAG_LIMIT = 10;
export const FOOTNOTE_TAG_LENGTH_LIMIT = 30;
export const FOOTNOTE_SEARCH_QUERY_LIMIT = 100;

export type FootnoteLibraryInput = {
  title: string;
  content: string;
  category: FootnoteCategory;
  scope: FootnoteScope;
  tags: string[];
  sourceRef: string;
};

export type FootnoteLibraryItem = FootnoteLibraryInput & {
  id: number;
  useCount: number;
  lastUsedAt: string | null;
  myUseCount: number;
  myLastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
};

export type FootnoteSearchParams = {
  q: string;
  category?: FootnoteCategory;
  scope?: FootnoteScope;
  sort: FootnoteSort;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export class FootnoteInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FootnoteInputError';
  }
}

function normalizeTags(raw: unknown): string[] {
  if (raw === undefined || raw === null || raw === '') return [];
  let parts: unknown[];
  if (typeof raw === 'string') {
    parts = raw.split(',');
  } else if (Array.isArray(raw)) {
    parts = raw;
  } else {
    throw new FootnoteInputError('태그는 문자열 배열 또는 쉼표로 구분된 문자열이어야 합니다.');
  }

  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    if (typeof part !== 'string') {
      throw new FootnoteInputError('각 태그는 문자열이어야 합니다.');
    }
    const tag = part.trim();
    if (!tag) continue;
    if (tag.length > FOOTNOTE_TAG_LENGTH_LIMIT) {
      throw new FootnoteInputError(`태그는 항목당 ${FOOTNOTE_TAG_LENGTH_LIMIT}자 이하로 입력하세요.`);
    }
    if (!seen.has(tag)) {
      seen.add(tag);
      normalized.push(tag);
    }
  }

  if (normalized.length > FOOTNOTE_TAG_LIMIT) {
    throw new FootnoteInputError(`태그는 최대 ${FOOTNOTE_TAG_LIMIT}개까지 등록할 수 있습니다.`);
  }
  return normalized;
}

export function parseFootnoteLibraryInput(raw: unknown): FootnoteLibraryInput {
  if (!isRecord(raw)) {
    throw new FootnoteInputError('주석 입력 형식이 올바르지 않습니다.');
  }

  if (typeof raw.title !== 'string') {
    throw new FootnoteInputError('주석 제목을 입력하세요.');
  }
  const title = raw.title.trim();
  if (!title) {
    throw new FootnoteInputError('주석 제목을 입력하세요.');
  }
  if (title.length > FOOTNOTE_TITLE_LIMIT) {
    throw new FootnoteInputError(`주석 제목은 ${FOOTNOTE_TITLE_LIMIT}자 이하로 입력하세요.`);
  }

  if (typeof raw.content !== 'string') {
    throw new FootnoteInputError('주석 본문을 입력하세요.');
  }
  const content = raw.content.trim();
  if (!content) {
    throw new FootnoteInputError('주석 본문을 입력하세요.');
  }
  if (content.length > statementTextLimit) {
    throw new FootnoteInputError(`주석 본문은 ${statementTextLimit}자 이하로 입력하세요.`);
  }

  let category: FootnoteCategory = '기타';
  if (raw.category !== undefined && raw.category !== null && raw.category !== '') {
    if (typeof raw.category !== 'string' || !(FOOTNOTE_CATEGORIES as readonly string[]).includes(raw.category)) {
      throw new FootnoteInputError('올바른 주석 분류를 선택하세요.');
    }
    category = raw.category as FootnoteCategory;
  }

  let scope: FootnoteScope = 'personal';
  if (raw.scope !== undefined && raw.scope !== null && raw.scope !== '') {
    if (typeof raw.scope !== 'string' || !(FOOTNOTE_SCOPES as readonly string[]).includes(raw.scope)) {
      throw new FootnoteInputError('올바른 공유 범위를 선택하세요.');
    }
    scope = raw.scope as FootnoteScope;
  }

  let sourceRef = '';
  if (raw.sourceRef !== undefined && raw.sourceRef !== null) {
    if (typeof raw.sourceRef !== 'string') {
      throw new FootnoteInputError('근거 법령·판례 출처는 문자열이어야 합니다.');
    }
    sourceRef = raw.sourceRef.trim();
    if (sourceRef.length > FOOTNOTE_SOURCE_REF_LIMIT) {
      throw new FootnoteInputError(`근거 법령·판례 출처는 ${FOOTNOTE_SOURCE_REF_LIMIT}자 이하로 입력하세요.`);
    }
  }

  const tags = normalizeTags(raw.tags);

  return { title, content, category, scope, tags, sourceRef };
}

export function parseFootnoteSearchQuery(searchParams: URLSearchParams): FootnoteSearchParams {
  const rawQ = (searchParams.get('q') ?? '').trim();
  const q = rawQ.slice(0, FOOTNOTE_SEARCH_QUERY_LIMIT);

  const rawCategory = searchParams.get('category') ?? '';
  const category = (FOOTNOTE_CATEGORIES as readonly string[]).includes(rawCategory)
    ? (rawCategory as FootnoteCategory)
    : undefined;

  const rawScope = searchParams.get('scope') ?? '';
  const scope = (FOOTNOTE_SCOPES as readonly string[]).includes(rawScope)
    ? (rawScope as FootnoteScope)
    : undefined;

  const rawSort = searchParams.get('sort') ?? '';
  const sort = (FOOTNOTE_SORTS as readonly string[]).includes(rawSort)
    ? (rawSort as FootnoteSort)
    : 'popular';

  return { q, category, scope, sort };
}

export function escapeLikePattern(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

export type FootnoteLibraryRow = {
  id: number;
  user_id: number;
  scope: FootnoteScope;
  category: FootnoteCategory;
  title: string;
  content: string;
  tags: string[] | null;
  source_ref: string;
  use_count: number;
  last_used_at: Date | string | null;
  my_use_count?: number | null;
  my_last_used_at?: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

export function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

export function formatFootnoteLibraryRow(
  row: FootnoteLibraryRow,
  user: { id: number; role: string } | null,
): FootnoteLibraryItem {
  const isOwnPersonal = Boolean(user && row.scope === 'personal' && row.user_id === user.id);
  const myUseCount =
    row.my_use_count !== undefined && row.my_use_count !== null
      ? Number(row.my_use_count)
      : isOwnPersonal
        ? Number(row.use_count ?? 0)
        : 0;
  const myLastUsedAt =
    row.my_last_used_at !== undefined
      ? row.my_last_used_at
        ? toIsoString(row.my_last_used_at)
        : null
      : isOwnPersonal && row.last_used_at
        ? toIsoString(row.last_used_at)
        : null;
  return {
    id: row.id,
    scope: row.scope,
    category: row.category,
    title: row.title,
    content: row.content,
    tags: Array.isArray(row.tags) ? row.tags : [],
    sourceRef: row.source_ref ?? '',
    useCount: Number(row.use_count ?? 0),
    lastUsedAt: row.last_used_at ? toIsoString(row.last_used_at) : null,
    myUseCount,
    myLastUsedAt,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    canEdit: user ? (row.scope === 'shared' ? user.role === 'ADMIN' : row.user_id === user.id) : false,
  };
}
