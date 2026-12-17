import { NextResponse } from 'next/server';
import { baseline } from '@/lib/auction/standards';

export function GET() {
  return NextResponse.json(baseline, { headers: { 'Cache-Control': 'no-store' } });
}
