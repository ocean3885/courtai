'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/auth/AuthProvider';
import { MainLayout } from '@/components/layout';

type RecentWorkCategory = 'rehab' | 'litigation' | 'auction';

type RecentWorkItem = {
  key: string;
  category: RecentWorkCategory;
  title: string;
  meta: string;
  updatedAt: string;
  href: string;
  cta: string;
};

const CATEGORY_BADGE: Record<RecentWorkCategory, { label: string; className: string }> = {
  rehab: { label: '개인회생', className: 'border-[#b9d9d7] bg-[#e2f2f1] text-[#0d5c59]' },
  litigation: { label: '소송비용액확정', className: 'border-[#cbd5e1] bg-[#eef2f6] text-[#17365d]' },
  auction: { label: '경매배당', className: 'border-[#d6d3d1] bg-[#f5f5f4] text-[#44403c]' },
};

const services = [
  {
    title: '소송비용액확정',
    badge: '당사자·비용·계산서',
    description: '심급별 소가·지출비용·부담주문을 입력해 상환액 계산서와 HWPX를 생성합니다.',
    href: '/litigation-costs',
    cta: '소송비용액확정 열기',
    primary: true,
  },
  {
    title: '개인회생 서류 작성',
    badge: '채권자목록·변제계획안',
    description: '채무자·채권자 정보로 채권자목록과 변제계획안을 작성합니다.',
    href: '/case-input',
    cta: '작성 시작',
    primary: true,
  },
  {
    title: '경매배당',
    badge: '배당표 산출',
    description: '배당재단과 채권 순위·배당액을 정리하고 배당 계산표를 확인합니다.',
    href: '/auction-distribution',
    cta: '경매배당 열기',
    primary: true,
  },
  {
    title: '내 사건과 문서',
    badge: '저장 자료',
    description: '계정에 저장된 사건 자료를 불러와 수정하고 생성된 문서를 확인합니다.',
    href: '/case-list',
    cta: '사건 목록',
    primary: false,
  },
] as const;

export default function HomePage() {
  const { user } = useAuth();
  const [recentItems, setRecentItems] = useState<RecentWorkItem[]>([]);
  const [fetchStatus, setFetchStatus] = useState<'loading' | 'ready' | 'error' | 'guest'>('loading');

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    Promise.allSettled([
      fetch('/api/creditors'),
      fetch('/api/litigation-costs'),
      fetch('/api/auction-distributions'),
    ]).then(async ([rehabRes, litRes, aucRes]) => {
      if (cancelled) return;

      const responses = [rehabRes, litRes, aucRes];
      if (responses.every(r => r.status === 'fulfilled' && r.value.status === 401)) {
        setFetchStatus('guest');
        return;
      }

      const items: RecentWorkItem[] = [];
      let succeeded = 0;

      if (rehabRes.status === 'fulfilled' && rehabRes.value.ok) {
        succeeded++;
        const data = await rehabRes.value.json();
        if (Array.isArray(data)) {
          for (const row of data) {
            items.push({
              key: `rehab-${row.id}`,
              category: 'rehab',
              title: row.title,
              meta: `문서 ${Array.isArray(row.documents) ? row.documents.length : 0}건`,
              updatedAt: row.updated_at,
              href: `/case-input?id=${row.id}`,
              cta: '이어서 작성',
            });
          }
        }
      }

      if (litRes.status === 'fulfilled' && litRes.value.ok) {
        succeeded++;
        const data = await litRes.value.json();
        if (Array.isArray(data)) {
          for (const row of data) {
            items.push({
              key: `litigation-${row.id}`,
              category: 'litigation',
              title: row.title,
              meta: [row.court, row.case_number].filter(Boolean).join(' · '),
              updatedAt: row.updated_at,
              href: `/litigation-costs?id=${row.id}`,
              cta: '열기',
            });
          }
        }
      }

      if (aucRes.status === 'fulfilled' && aucRes.value.ok) {
        succeeded++;
        const data = await aucRes.value.json();
        if (Array.isArray(data)) {
          for (const row of data) {
            items.push({
              key: `auction-${row.id}`,
              category: 'auction',
              title: row.title,
              meta: [row.court, row.case_number].filter(Boolean).join(' · '),
              updatedAt: row.updated_at,
              href: '/auction-distribution',
              cta: '열기',
            });
          }
        }
      }

      if (cancelled) return;
      if (succeeded === 0) {
        setFetchStatus('error');
        return;
      }

      items.sort((a, b) => (new Date(b.updatedAt).getTime() || 0) - (new Date(a.updatedAt).getTime() || 0));
      setRecentItems(items);
      setFetchStatus('ready');
    }).catch(() => {
      if (!cancelled) setFetchStatus('error');
    });

    return () => { cancelled = true; };
  }, [user]);

  const status = !user ? 'guest' : fetchStatus;

  return (
    <MainLayout wide>
      <div className="w-full space-y-6 px-4 py-5 text-[#17365d] md:px-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#dce2e8] pb-3">
          <h1 className="border-l-4 border-[#137975] pl-2.5 text-xl font-bold text-[#17365d]">업무 홈</h1>
          <p className="text-[13px] text-[#4b6086]">원하는 법원 업무 서비스를 선택하세요.</p>
        </div>

        <section aria-label="업무 서비스" className="space-y-3">
          <h2 className="flex items-center gap-2 border-b border-[#4b6086] pb-1.5 text-sm font-bold text-[#17365d]">
            <span aria-hidden="true" className="text-[#137975]">▪</span>
            주요 업무 서비스
          </h2>
          <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-4">
            {services.map((service) => (
              <div
                key={service.href}
                className="flex flex-col justify-between gap-3 rounded-[4px] border border-[#dce2e8] border-t-2 border-t-[#4b6086] bg-white p-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-[#17365d]">{service.title}</h3>
                    <span className="rounded-[3px] bg-[#e2f2f1] px-2 py-0.5 text-[11px] font-semibold text-[#0d5c59]">
                      {service.badge}
                    </span>
                  </div>
                  <p className="text-[13px] leading-relaxed text-[#4b6086]">{service.description}</p>
                </div>
                <div>
                  <Link
                    href={service.href}
                    className={
                      service.primary
                        ? 'inline-flex items-center rounded-[3px] bg-[#137975] px-4 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]'
                        : 'inline-flex items-center rounded-[3px] border border-[#bdc6d0] bg-white px-4 py-1.5 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/60 hover:text-[#0d605e]'
                    }
                  >
                    {service.cta}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3" aria-label="최근 작업">
          <div className="flex items-center justify-between border-b border-[#4b6086] pb-1.5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#17365d]">
              <span aria-hidden="true" className="text-[#137975]">▪</span>
              최근 작업
            </h2>
            <Link href="/case-list" className="text-[13px] font-semibold text-[#137975] hover:underline">
              전체 보기
            </Link>
          </div>
          <div className="rounded-[4px] border border-[#dce2e8] bg-white px-4 py-3 text-[13.5px]">
            {status === 'loading' && <p role="status" className="py-1 text-[#4b6086]">불러오는 중입니다.</p>}
            {status === 'guest' && (
              <p className="py-1 text-[#355070]">
                최근 작업은 <Link href="/auth/login" className="font-semibold text-[#137975] underline">로그인</Link> 후 확인할 수 있습니다. 비회원도 서류 작성을 체험할 수 있습니다.
              </p>
            )}
            {status === 'error' && (
              <p role="alert" className="py-1 text-[#b42318]">
                최근 작업을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.
              </p>
            )}
            {status === 'ready' && (
              recentItems.length ? (
                <ul className="divide-y divide-[#dce2e8]">
                  {recentItems.slice(0, 5).map(item => {
                    const badge = CATEGORY_BADGE[item.category];
                    return (
                      <li key={item.key} className="-mx-2 flex flex-wrap items-center justify-between gap-3 rounded-[3px] px-2 py-2.5 transition-colors hover:bg-[#f0f8f8]">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`inline-flex shrink-0 items-center rounded-[3px] border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}>
                              {badge.label}
                            </span>
                            <Link href={item.href} className="font-semibold text-[#17365d] hover:text-[#137975] hover:underline">
                              {item.title}
                            </Link>
                          </div>
                          <p className="mt-0.5 text-xs text-[#4b6086]">
                            {new Date(item.updatedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
                            {item.meta ? ` · ${item.meta}` : ''}
                          </p>
                        </div>
                        <Link
                          href={item.href}
                          className="rounded-[3px] border border-[#bdc6d0] bg-white px-3 py-1 text-xs font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1] hover:text-[#0d605e]"
                        >
                          {item.cta}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="py-1 text-[#4b6086]">저장된 작업이 없습니다. 새 서류 작성을 시작해주세요.</p>
              )
            )}
          </div>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#dce2e8] border-l-[3px] border-l-[#137975] bg-[#f4f8fb] px-4 py-3">
          <div className="space-y-0.5">
            <h2 className="text-sm font-bold text-[#17365d]">문의하기</h2>
            <p className="text-[13px] text-[#4b6086]">사용 중 불편한 점이나 개선 의견을 남겨주세요.</p>
          </div>
          <Link
            href="/inquiry"
            className="rounded-[3px] border border-[#137975] bg-white px-3.5 py-1.5 text-[13px] font-semibold text-[#0d605e] transition-colors hover:bg-[#e2f2f1]"
          >
            문의 접수
          </Link>
        </section>
      </div>
    </MainLayout>
  );
}
