'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/AuthProvider';

export function Header({ onMenuClick }: { onMenuClick?: () => void }) {
  const { user, setUser } = useAuth();
  const router = useRouter();

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    router.push('/');
    router.refresh();
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[#dce2e8] bg-white/95 backdrop-blur">
      <div className="flex h-14 items-center justify-between gap-2 px-4 sm:gap-4 md:px-7">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
          <div className="flex items-center gap-2 md:hidden">
            <button
              onClick={onMenuClick}
              className="rounded-[3px] p-1.5 text-[#17365d] hover:bg-[#e2f2f1]"
              aria-label="메뉴 열기"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            <Link href="/" className="flex items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] bg-[#137975] text-xs font-bold text-white">
                CE
              </span>
              <span className="whitespace-nowrap text-sm font-bold text-[#17365d] sm:text-base">Court-Easy</span>
            </Link>
          </div>

          <form role="search" action="/case-list" method="get" className="relative hidden w-full max-w-[304px] md:block">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#4b6086]">
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m21 21-4.3-4.3M10.8 18a7.2 7.2 0 1 1 0-14.4 7.2 7.2 0 0 1 0 14.4Z" />
              </svg>
            </span>
            <input
              type="search"
              aria-label="사건 제목 검색"
              name="q"
              placeholder="사건 제목 검색"
              className="h-9 w-full rounded-[3px] border border-[#bdc6d0] bg-[#f8fafc] py-1.5 pl-9 pr-3 text-[13.5px] text-[#17365d] outline-none transition placeholder:text-slate-400 focus:border-[#137975] focus:bg-white focus:ring-2 focus:ring-[#e2f2f1]"
            />
          </form>
        </div>

        <div className="flex items-center gap-3">
          {user ? (
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#e2f2f1] text-[#137975]">
                <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.1 0-7.5 2.1-7.5 4.7 0 1.2 1 2.3 2.3 2.3h10.4c1.3 0 2.3-1.1 2.3-2.3 0-2.6-3.4-4.7-7.5-4.7Z" />
                </svg>
              </div>
              <Link
                href="/auth/change-password"
                className="hidden text-[13.5px] font-semibold text-[#17365d] transition-colors hover:text-[#137975] sm:block"
                title="비밀번호 변경"
              >
                {user.username}님
              </Link>
              <button
                onClick={handleLogout}
                className="rounded-[3px] border border-[#dce2e8] bg-white px-2.5 py-1 text-xs font-medium text-[#4b6086] transition-colors hover:border-[#b42318]/40 hover:bg-[#fff6f5] hover:text-[#b42318]"
              >
                로그아웃
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/auth/login"
                className="rounded-[3px] border border-[#bdc6d0] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/60 hover:text-[#0d605e]"
              >
                로그인
              </Link>
              <Link
                href="/auth/signup"
                className="rounded-[3px] bg-[#137975] px-3.5 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
              >
                회원가입
              </Link>
            </div>
          )}

        </div>
      </div>
    </header>
  );
}
