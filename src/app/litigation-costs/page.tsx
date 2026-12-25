'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/auth/AuthProvider';
import { MainLayout } from '@/components/layout';

import './workspace.css';
import { examples } from './examples';
import PartyForm from './PartyForm';

export default function LitigationCostsPage() {
  return <Suspense fallback={<p>소송비용 입력 화면을 준비하고 있습니다.</p>}><Workspace /></Suspense>;
}

function Workspace() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get('example');
  const initialCaseId = params.get('id');
  const example = examples.find(item => item.id === id);
  const { user } = useAuth();
  const account = user ? String(user.id) : 'guest';
  if (id !== null && !example) return <MainLayout wide>
    <div className="p-5">등록되지 않은 예시입니다. <a className="underline" href="/litigation-costs">소송비용액확정으로 이동</a></div>
  </MainLayout>;
  return (
    <MainLayout wide>
      <div className="lc-workspace">
        <div className="lc-title">
          <h1 className="text-lg font-bold text-slate-900">소송비용액확정{example && ` · 예시 ${example.no} ${example.title}`}</h1>
          <p className="text-sm text-slate-600">
            Enter 다음 입력 · Shift + Enter 이전 입력{account !== 'guest' && ' · Ctrl + S 계정 저장'}
          </p>
        </div>
        <div data-case-form>
          <PartyForm
            key={example ? `example-${example.id}-${account}` : account}
            account={account}
            example={example}
            initialCaseId={example ? undefined : (initialCaseId ?? undefined)}
            onSelectExample={(next) => router.push(`/litigation-costs?example=${next.id}`)}
          />
        </div>
      </div>
    </MainLayout>
  );
}
