import { NextRequest, NextResponse } from 'next/server';
import { getUserIdFromRequest } from '@/lib/auth';
import { query } from '@/lib/db';
import { saveDistribution } from '@/lib/auction/save';

export async function GET(request: NextRequest) {
  try {
    const userId = await getUserIdFromRequest(request);
    if (!userId) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });
    const records = (await query(`
      SELECT
        id,
        title,
        court,
        case_number,
        data->>'version' AS version,
        data->>'editor' AS editor,
        NULLIF(data#>>'{input,distributionDate}', '') AS distribution_date,
        updated_at
      FROM auction_distribution_cases
      WHERE user_id = $1
      ORDER BY updated_at DESC, id DESC
    `, [userId])).rows;
    return NextResponse.json(records);
  } catch (error) {
    console.error('Auction distribution list error:', error);
    return NextResponse.json({ error: '저장 자료를 불러오지 못했습니다.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await getUserIdFromRequest(request);
    if (!userId) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });
    return await saveDistribution(await request.json(), userId);
  } catch (error) {
    console.error('Auction distribution save error:', error);
    return NextResponse.json({ error: '저장 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
