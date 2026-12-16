import { redirect } from 'next/navigation';

export default async function LiveBookmark({ searchParams }: { searchParams: Promise<{ case?: string | string[] }> }) {
  const id = (await searchParams).case;
  redirect('/auction-distribution' + (typeof id === 'string' && /^[1-9]\d*$/.test(id) ? '?case=' + id : ''));
}
