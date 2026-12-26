import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { query } from '@/lib/db';
import { toIsoString } from '@/lib/footnote-library-validation';
import { consumeAttempt } from '@/lib/rate-limit';

type RouteContext = { params: Promise<{ id: string }> };

const PG_INT_MAX = 2_147_483_647;

function validId(id: string): boolean {
  const num = Number(id);
  return /^\d+$/.test(id) && Number.isSafeInteger(num) && num > 0 && num <= PG_INT_MAX;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: '주석을 찾을 수 없습니다.' }, { status: 404 });

    const clientIp =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip')?.trim() ||
      'unknown';
    const limitKey = user ? `footnote-use:u:${user.id}` : `footnote-use:ip:${clientIp}`;
    const retryAfter = consumeAttempt(limitKey, 60, 60_000);
    if (retryAfter > 0) {
      return NextResponse.json(
        { error: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } },
      );
    }

const isUndefinedTableError = (error: unknown): boolean =>
  Boolean(error && typeof error === 'object' && (error as { code?: unknown }).code === '42P01');

    const row = user
      ? (await query<{ id: number; use_count: number; last_used_at: Date | string | null }>(
          `
            UPDATE __SCHEMA__.litigation_footnote_library
            SET use_count = use_count + 1, last_used_at = CURRENT_TIMESTAMP
            WHERE id = $1 AND (user_id = $2 OR scope = 'shared')
            RETURNING id, use_count, last_used_at
          `,
          [id, user.id],
          { direct: true },
        )).rows[0]
      : (await query<{ id: number; use_count: number; last_used_at: Date | string | null }>(
          `
            UPDATE __SCHEMA__.litigation_footnote_library
            SET use_count = use_count + 1, last_used_at = CURRENT_TIMESTAMP
            WHERE id = $1 AND scope = 'shared'
            RETURNING id, use_count, last_used_at
          `,
          [id],
          { direct: true },
        )).rows[0];
    if (!row) return NextResponse.json({ error: '주석을 찾을 수 없습니다.' }, { status: 404 });

    const lastUsedAt = row.last_used_at ? toIsoString(row.last_used_at) : null;
    let myUseCount = 0;
    let myLastUsedAt: string | null = null;
    if (user) {
      try {
        const usageRow = (await query<{ use_count: number; last_used_at: Date | string | null }>(
          `
            INSERT INTO __SCHEMA__.litigation_footnote_usage (user_id, footnote_id, use_count, last_used_at)
            VALUES ($1, $2, 1, CURRENT_TIMESTAMP)
            ON CONFLICT (user_id, footnote_id)
            DO UPDATE SET
              use_count = __SCHEMA__.litigation_footnote_usage.use_count + 1,
              last_used_at = CURRENT_TIMESTAMP
            RETURNING use_count, last_used_at
          `,
          [user.id, row.id],
          { direct: true },
        )).rows[0];
        if (usageRow) {
          myUseCount = Number(usageRow.use_count);
          myLastUsedAt = usageRow.last_used_at ? toIsoString(usageRow.last_used_at) : null;
        }
      } catch (error) {
        if (!isUndefinedTableError(error)) throw error;
        myUseCount = Number(row.use_count);
        myLastUsedAt = lastUsedAt;
      }
    }

    return NextResponse.json({
      id: row.id,
      useCount: Number(row.use_count),
      lastUsedAt,
      myUseCount,
      myLastUsedAt,
    });
  } catch (error) {
    console.error('Footnote library use error:', error);
    return NextResponse.json({ error: '사용 기록 업데이트 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
