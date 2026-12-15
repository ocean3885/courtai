'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/auth/AuthProvider';
import { MainLayout } from '@/components/layout';

import './workspace.css';
import PartyForm from './PartyForm';

export default function LitigationCostsPage() {
  return <Suspense fallback={<p>소송비용 입력 화면을 준비하고 있습니다.</p>}><Workspace /></Suspense>;
}

function Workspace() {
  const example = useSearchParams().get('example') === 'partial-counter';
  const { user } = useAuth();
  const account = user ? String(user.id) : 'guest';
  return (
    <MainLayout wide>
      <div className="lc-workspace">
        <div className="lc-title">
          <h1 className="text-lg font-bold text-slate-900">소송비용액확정{example && ' · 일부반소 예제'}</h1>
          <p className="text-sm text-slate-600">
            Enter 다음 입력 · Shift + Enter 이전 입력{!example && ' · Ctrl + S 계정 저장'}
          </p>
        </div>
        <div data-case-form>
          <PartyForm key={example ? `example-${account}` : account} account={account} example={example} />
        </div>
      </div>
    </MainLayout>
  );
}
