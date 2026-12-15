'use client';

import { useAuth } from '@/components/auth/AuthProvider';
import { MainLayout } from '@/components/layout';

import './workspace.css';
import PartyForm from './PartyForm';

export default function LitigationCostsPage() {
  const { user } = useAuth();
  const account = user ? String(user.id) : 'guest';
  return (
    <MainLayout wide>
      <div className="lc-workspace">
        <div className="lc-title">
          <h1 className="text-lg font-bold text-slate-900">소송비용액확정</h1>
          <p className="text-sm text-slate-600">
            Enter 다음 입력 · Shift + Enter 이전 입력 · Ctrl + S 계정 저장
          </p>
        </div>
        <div data-case-form>
          <PartyForm key={account} account={account} />
        </div>
      </div>
    </MainLayout>
  );
}
