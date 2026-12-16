import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getAdminView, publish } from '@/lib/auction/standards-db';
import { StandardError } from '@/lib/auction/standards';

async function handle(request:NextRequest,write:boolean) {
  try {
    const user=await getUserFromRequest(request);
    if (user?.role !== 'ADMIN') return NextResponse.json({error:'관리자 권한이 필요합니다.'},{status:user?403:401});
    if (write && (request.headers.get('sec-fetch-site')==='cross-site' ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/json'))
      return NextResponse.json({error:'올바른 저장 요청이 아닙니다.'},{status:400});
    const body=write ? await publish(await request.json(),user) : await getAdminView();
    return NextResponse.json(body,{headers:{'Cache-Control':'private, no-store'}});
  } catch(error) {
    if (error instanceof StandardError) return NextResponse.json({error:error.message},{status:error.status});
    if (error instanceof SyntaxError) return NextResponse.json({error:'입력 형식이 올바르지 않습니다.'},{status:400});
    return NextResponse.json({error:'경매배당 기준표 처리에 실패했습니다. 데이터베이스 연결과 마이그레이션을 확인하세요.'},{status:500});
  }
}
export function GET(request:NextRequest) { return handle(request,false); }
export function POST(request:NextRequest) { return handle(request,true); }
