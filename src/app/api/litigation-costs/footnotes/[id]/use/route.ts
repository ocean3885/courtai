import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { query } from '@/lib/db';
import { toIsoString } from '@/lib/footnote-library-validation';

type RouteContext = { params: Promise<{ id: string }> };

function validId(id: string): boolean {
  return /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id) > 0;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: '주석을 찾을 수 없습니다.' }, { status: 404 });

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

    return NextResponse.json({
      id: row.id,
      useCount: Number(row.use_count),
      lastUsedAt: row.last_used_at ? toIsoString(row.last_used_at) : null,
    });
  } catch (error) {
    console.error('Footnote library use error:', error);
    return NextResponse.json({ error: '사용 기록 업데이트 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
