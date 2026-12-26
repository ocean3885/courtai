import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { query } from '@/lib/db';
import {
  escapeLikePattern,
  FootnoteInputError,
  formatFootnoteLibraryRow,
  parseFootnoteLibraryInput,
  parseFootnoteSearchQuery,
  type FootnoteLibraryRow,
  type FootnoteSort,
} from '@/lib/footnote-library-validation';

const SORT_SQL: Record<FootnoteSort, string> = {
  popular: 'use_count DESC, last_used_at DESC NULLS LAST, updated_at DESC, id DESC',
  recent: 'last_used_at DESC NULLS LAST, updated_at DESC, id DESC',
  latest: 'updated_at DESC, id DESC',
};

const USER_SORT_SQL: Record<FootnoteSort, string> = {
  popular: 'COALESCE(u.use_count, 0) DESC, u.last_used_at DESC NULLS LAST, f.use_count DESC, f.updated_at DESC, f.id DESC',
  recent: 'u.last_used_at DESC NULLS LAST, f.updated_at DESC, f.id DESC',
  latest: 'f.updated_at DESC, f.id DESC',
};

const SELECT_COLUMNS =
  'id, user_id, scope, category, title, content, tags, source_ref, use_count, last_used_at, created_at, updated_at';

const JOINED_SELECT_COLUMNS =
  'f.id, f.user_id, f.scope, f.category, f.title, f.content, f.tags, f.source_ref, f.use_count, f.last_used_at, COALESCE(u.use_count, 0) AS my_use_count, u.last_used_at AS my_last_used_at, f.created_at, f.updated_at';

const isUndefinedTableError = (error: unknown): boolean =>
  Boolean(error && typeof error === 'object' && (error as { code?: unknown }).code === '42P01');

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    const { q, category, scope, sort } = parseFootnoteSearchQuery(request.nextUrl.searchParams);

    if (!user && scope === 'personal') {
      return NextResponse.json({
        items: [],
        canManageShared: false,
        isAuthenticated: false,
      });
    }

    const loadRows = async (withUsageJoin: boolean) => {
      const prefix = withUsageJoin ? 'f.' : '';
      const conditions: string[] = [];
      const params: unknown[] = [];

      if (withUsageJoin && user) {
        params.push(user.id);
      }

      if (!user) {
        conditions.push(`${prefix}scope = 'shared'`);
      } else if (scope === 'personal') {
        if (!withUsageJoin) params.push(user.id);
        conditions.push(`${prefix}user_id = $1 AND ${prefix}scope = 'personal'`);
      } else if (scope === 'shared') {
        conditions.push(`${prefix}scope = 'shared'`);
      } else {
        if (!withUsageJoin) params.push(user.id);
        conditions.push(`(${prefix}user_id = $1 OR ${prefix}scope = 'shared')`);
      }

      if (category) {
        params.push(category);
        conditions.push(`${prefix}category = $${params.length}`);
      }

      if (q) {
        params.push(`%${escapeLikePattern(q)}%`);
        const k = `$${params.length}`;
        conditions.push(
          `(${prefix}title ILIKE ${k} ESCAPE '\\' OR ${prefix}content ILIKE ${k} ESCAPE '\\' OR ${prefix}source_ref ILIKE ${k} ESCAPE '\\' OR EXISTS (SELECT 1 FROM unnest(${prefix}tags) AS t WHERE t ILIKE ${k} ESCAPE '\\'))`,
        );
      }

      const sql = withUsageJoin && user
        ? `
            SELECT ${JOINED_SELECT_COLUMNS}
            FROM __SCHEMA__.litigation_footnote_library f
            LEFT JOIN __SCHEMA__.litigation_footnote_usage u
              ON u.footnote_id = f.id AND u.user_id = $1
            WHERE ${conditions.join(' AND ')}
            ORDER BY ${USER_SORT_SQL[sort]}
            LIMIT 500
          `
        : `
            SELECT ${SELECT_COLUMNS}
            FROM __SCHEMA__.litigation_footnote_library
            WHERE ${conditions.join(' AND ')}
            ORDER BY ${SORT_SQL[sort]}
            LIMIT 500
          `;
      return (await query<FootnoteLibraryRow>(sql, params, { direct: true })).rows;
    };

    let rows: FootnoteLibraryRow[];
    if (user) {
      try {
        rows = await loadRows(true);
      } catch (error) {
        if (!isUndefinedTableError(error)) throw error;
        rows = await loadRows(false);
      }
    } else {
      rows = await loadRows(false);
    }

    return NextResponse.json({
      items: rows.map(row => formatFootnoteLibraryRow(row, user)),
      canManageShared: user?.role === 'ADMIN',
      isAuthenticated: Boolean(user),
    });
  } catch (error) {
    console.error('Footnote library list error:', error);
    return NextResponse.json({ error: '주석 라이브러리를 불러오지 못했습니다.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: '요청 본문의 JSON 형식이 올바르지 않습니다.' }, { status: 400 });
    }
    const input = parseFootnoteLibraryInput(body);
    if (input.scope === 'shared' && user.role !== 'ADMIN') {
      return NextResponse.json({ error: '공용 주석은 관리자만 등록할 수 있습니다.' }, { status: 403 });
    }

    const row = (await query<FootnoteLibraryRow>(
      `
        INSERT INTO litigation_footnote_library (user_id, scope, category, title, content, tags, source_ref)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING ${SELECT_COLUMNS}
      `,
      [user.id, input.scope, input.category, input.title, input.content, input.tags, input.sourceRef],
    )).rows[0];

    return NextResponse.json({
      item: formatFootnoteLibraryRow(row, user),
      message: '주석 라이브러리에 저장되었습니다.',
    });
  } catch (error) {
    if (error instanceof FootnoteInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Footnote library save error:', error);
    return NextResponse.json({ error: '주석 저장 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
