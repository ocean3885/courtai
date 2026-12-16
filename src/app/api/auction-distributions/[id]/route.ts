import { NextRequest, NextResponse } from 'next/server';
import { getUserIdFromRequest } from '@/lib/auth';
import { query } from '@/lib/db';
import { saveDistribution } from '@/lib/auction/save';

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
    return await saveDistribution(await request.json(), userId, id);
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
