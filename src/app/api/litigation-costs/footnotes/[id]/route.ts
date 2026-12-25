import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { query } from '@/lib/db';
import {
  FootnoteInputError,
  formatFootnoteLibraryRow,
  parseFootnoteLibraryInput,
  type FootnoteLibraryRow,
  type FootnoteScope,
} from '@/lib/footnote-library-validation';

type RouteContext = { params: Promise<{ id: string }> };

const PG_INT_MAX = 2_147_483_647;

function validId(id: string): boolean {
  const num = Number(id);
  return /^\d+$/.test(id) && Number.isSafeInteger(num) && num > 0 && num <= PG_INT_MAX;
}

const SELECT_COLUMNS =
  'id, user_id, scope, category, title, content, tags, source_ref, use_count, last_used_at, created_at, updated_at';

async function loadEditableTarget(id: string, user: { id: number; role: string }) {
  const existing = (await query<{ id: number; user_id: number; scope: FootnoteScope }>(
    'SELECT id, user_id, scope FROM litigation_footnote_library WHERE id = $1',
    [id],
  )).rows[0];
  if (!existing) return { error: NextResponse.json({ error: '주석을 찾을 수 없습니다.' }, { status: 404 }) };
  if (existing.scope === 'shared') {
    if (user.role !== 'ADMIN') {
      return { error: NextResponse.json({ error: '공용 주석은 관리자만 수정·삭제할 수 있습니다.' }, { status: 403 }) };
    }
  } else if (existing.user_id !== user.id) {
    return { error: NextResponse.json({ error: '주석을 찾을 수 없습니다.' }, { status: 404 }) };
  }
  return { existing };
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: '주석을 찾을 수 없습니다.' }, { status: 404 });

    const target = await loadEditableTarget(id, user);
    if ('error' in target) return target.error;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: '요청 본문의 JSON 형식이 올바르지 않습니다.' }, { status: 400 });
    }
    const input = parseFootnoteLibraryInput(body);
    if (input.scope === 'shared' && user.role !== 'ADMIN') {
      return NextResponse.json({ error: '공용 주석은 관리자만 등록·변경할 수 있습니다.' }, { status: 403 });
    }

    const isAdmin = user.role === 'ADMIN';
    const row = (await query<FootnoteLibraryRow>(
      `
        UPDATE litigation_footnote_library
        SET scope = $1, category = $2, title = $3, content = $4, tags = $5, source_ref = $6,
            user_id = CASE WHEN scope = 'shared' AND $1 = 'personal' THEN $9 ELSE user_id END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $7 AND ((scope = 'shared' AND $8::boolean) OR (scope = 'personal' AND user_id = $9))
        RETURNING ${SELECT_COLUMNS}
      `,
      [input.scope, input.category, input.title, input.content, input.tags, input.sourceRef, id, isAdmin, user.id],
    )).rows[0];
    if (!row) return NextResponse.json({ error: '주석을 찾을 수 없습니다.' }, { status: 404 });

    return NextResponse.json({
      item: formatFootnoteLibraryRow(row, user),
      message: '수정되었습니다.',
    });
  } catch (error) {
    if (error instanceof FootnoteInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Footnote library update error:', error);
    return NextResponse.json({ error: '주석 수정 중 오류가 발생했습니다.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: '주석을 찾을 수 없습니다.' }, { status: 404 });

    const target = await loadEditableTarget(id, user);
    if ('error' in target) return target.error;

    const isAdmin = user.role === 'ADMIN';
    const deleted = await query(
      `DELETE FROM litigation_footnote_library
       WHERE id = $1 AND ((scope = 'shared' AND $2::boolean) OR (scope = 'personal' AND user_id = $3))`,
      [id, isAdmin, user.id],
    );
    if (!deleted.rowCount) return NextResponse.json({ error: '주석을 찾을 수 없습니다.' }, { status: 404 });
    return NextResponse.json({ id: Number(id), message: '삭제되었습니다.' });
  } catch (error) {
    console.error('Footnote library delete error:', error);
    return NextResponse.json({ error: '주석 삭제 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
