import { restoreLitigationCase } from './caseMigration';

export type SavedLitigationCase = {
  id: number; title: string; court: string; case_number: string; application_date: string; updated_at: string;
};
type Fetcher = typeof fetch;
type StoredSummary = Omit<SavedLitigationCase, 'updated_at'> & { updated_at: string | null };
const endpoint = '/api/litigation-costs';
const record = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

async function request(url: string, init: RequestInit | undefined, fetcher: Fetcher): Promise<Record<string, unknown> | unknown[]> {
  const response = await fetcher(url, init);
  if (response.status === 401) throw Error('로그인 후 저장 자료를 사용할 수 있습니다.');
  let result: unknown = null;
  try {
    result = await response.json();
  } catch {
    if (!response.ok) throw Error('저장 자료 요청을 처리하지 못했습니다.');
    throw Error('저장 자료 응답의 구조가 올바르지 않습니다.');
  }
  if (!response.ok) throw Error(record(result) && typeof result.error === 'string' ? result.error : '저장 자료 요청을 처리하지 못했습니다.');
  if (!record(result) && !Array.isArray(result)) throw Error('저장 자료 응답의 구조가 올바르지 않습니다.');
  return result;
}

export async function listSavedCases(fetcher: Fetcher = fetch): Promise<SavedLitigationCase[]> {
  const result = await request(endpoint, undefined, fetcher);
  if (!Array.isArray(result) || !result.every((item): item is StoredSummary => record(item) && Number.isSafeInteger(item.id) && Number(item.id) > 0 &&
    ['title', 'court', 'case_number', 'application_date'].every(key => typeof item[key] === 'string') &&
    (item.updated_at === null || typeof item.updated_at === 'string')))
    throw Error('저장 자료 목록의 구조가 올바르지 않습니다.');
  return result.map(item => ({ ...item, updated_at: item.updated_at ?? '' }));
}

export async function loadLitigationCase(id: string, fetcher: Fetcher = fetch) {
  const result = await request(`${endpoint}/${id}`, undefined, fetcher);
  const data = record(result) ? restoreLitigationCase(result.data) : null;
  if (!record(result) || !Number.isSafeInteger(result.id) || Number(result.id) <= 0 || !data)
    throw Error('저장 자료의 구조가 올바르지 않습니다. 기존 입력은 유지됩니다.');
  return { id: Number(result.id), data };
}

export async function saveLitigationCase(id: number | null, input: unknown, fetcher: Fetcher = fetch) {
  const data = restoreLitigationCase(input);
  if (!data) throw Error('입력 자료의 구조를 확인하세요. 현재 입력은 유지됩니다.');
  const result = await request(id ? `${endpoint}/${id}` : endpoint, {
    method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }, fetcher);
  if (!record(result) || !Number.isSafeInteger(result.id) || Number(result.id) <= 0) throw Error('저장 결과의 자료 번호를 확인할 수 없습니다.');
  return { id: Number(result.id), message: typeof result.message === 'string' ? result.message : '저장되었습니다.' };
}

export async function deleteLitigationCase(id: number, fetcher: Fetcher = fetch) {
  const result = await request(`${endpoint}/${id}`, { method: 'DELETE' }, fetcher);
  return { message: record(result) && typeof result.message === 'string' ? result.message : '삭제되었습니다.' };
}
