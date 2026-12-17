import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { baseline } from '@/lib/auction/standards';

async function authorize(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (user?.role !== 'ADMIN') {
    return NextResponse.json({ error: '관리자 권한이 필요합니다.' }, { status: user ? 403 : 401 });
  }
}

export async function GET(request: NextRequest) {
  return (
    (await authorize(request)) ??
    NextResponse.json({ catalog: baseline, readOnly: true }, { headers: { 'Cache-Control': 'private, no-store' } })
  );
}

export async function POST(request: NextRequest) {
  return (
    (await authorize(request)) ??
    NextResponse.json(
      { error: '경매배당 기준표는 조회 전용입니다.' },
      { status: 405, headers: { Allow: 'GET, HEAD, OPTIONS' } },
    )
  );
}
