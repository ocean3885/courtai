import { NextResponse } from 'next/server';
import { transaction } from '@/lib/db';
import { readCatalog } from '@/lib/auction/standards-db';

export async function GET() {
  try {
    return NextResponse.json(await transaction(readCatalog),{headers:{'Cache-Control':'no-store'}});
  } catch {
    return NextResponse.json({error:'경매배당 기준표를 불러오지 못했습니다.'},{status:503});
  }
}
