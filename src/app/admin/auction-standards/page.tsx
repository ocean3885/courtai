import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { MainLayout } from '@/components/layout';
import { getUserFromToken } from '@/lib/auth';
import Standards from './Standards';

export default async function AuctionStandardsPage() {
  const user = await getUserFromToken((await cookies()).get('auth_token')?.value);
  if (!user) redirect('/auth/login');
  if (user.role !== 'ADMIN') redirect('/');
  return <MainLayout wide><Standards /></MainLayout>;
}
