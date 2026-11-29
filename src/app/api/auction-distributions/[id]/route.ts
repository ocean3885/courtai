import { NextRequest, NextResponse } from 'next/server';
import { getUserIdFromRequest } from '@/lib/auth';
import { query } from '@/lib/db';
import { validateAuctionCaseData } from '@/lib/auction-distribution';
import { validateAuctionCaseV2 } from '@/lib/auction-distribution-v2';

type RouteContext = { params: Promise<{ id: string }> };

function validId(id: string): boolean {
  return /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id) > 0;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const userId = await getUserIdFromRequest(request);
    if (!userId) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: '자료를 찾을 수 없습니다.' }, { status: 404 });
    const record = (await query(`
      SELECT id, title, data, updated_at
      FROM auction_distribution_cases
      WHERE id = $1 AND user_id = $2
    `, [id, userId])).rows[0];
    if (!record) return NextResponse.json({ error: '자료를 찾을 수 없습니다.' }, { status: 404 });
    return NextResponse.json(record);
  } catch (error) {
    console.error('Auction distribution fetch error:', error);
    return NextResponse.json({ error: '자료를 불러오지 못했습니다.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const userId = await getUserIdFromRequest(request);
    if (!userId) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: '자료를 찾을 수 없습니다.' }, { status: 404 });
    const data: unknown = await request.json();
    if (!validateAuctionCaseData(data) && !validateAuctionCaseV2(data)) {
      return NextResponse.json({ error: '저장 자료의 형식이 올바르지 않습니다.' }, { status: 400 });
    }
    const title = data.caseNumber.trim() || data.propertyLabel.trim() || '경매배당 사건';
    const result = await query(`
      UPDATE auction_distribution_cases
      SET title = $1, court = $2, case_number = $3, data = $4::jsonb,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $5 AND user_id = $6 AND data->>'version' = $7
    `, [title, data.court, data.caseNumber, JSON.stringify(data), id, userId, String(data.version)]);
    if (!result.rowCount) return NextResponse.json({ error: '자료를 찾을 수 없습니다.' }, { status: 404 });
    return NextResponse.json({ id: Number(id), message: '수정되었습니다.' });
  } catch (error) {
    console.error('Auction distribution update error:', error);
    return NextResponse.json({ error: '수정 중 오류가 발생했습니다.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const userId = await getUserIdFromRequest(request);
    if (!userId) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });
    const { id } = await params;
    if (!validId(id)) return NextResponse.json({ error: '자료를 찾을 수 없습니다.' }, { status: 404 });
    const result = await query('DELETE FROM auction_distribution_cases WHERE id = $1 AND user_id = $2', [id, userId]);
    if (!result.rowCount) return NextResponse.json({ error: '자료를 찾을 수 없습니다.' }, { status: 404 });
    return NextResponse.json({ id: Number(id), message: '삭제되었습니다.' });
  } catch (error) {
    console.error('Auction distribution delete error:', error);
    return NextResponse.json({ error: '삭제 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
