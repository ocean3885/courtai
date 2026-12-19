'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function SignupPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('비밀번호가 일치하지 않습니다.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || '회원가입에 실패했습니다.');
      }

      alert('회원가입이 완료되었습니다. 로그인해 주세요.');
      router.push('/auth/login');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '요청 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#f4f6f8] px-4 py-10 text-[#17365d]">
      <div className="mx-auto w-full max-w-[400px]">
        <div className="mb-5 flex flex-col items-center text-center">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-[4px] bg-[#137975] text-base font-bold text-white">
              CE
            </span>
            <span className="text-xl font-bold tracking-tight text-[#17365d]">Court-Easy</span>
          </Link>
          <p className="mt-2 text-[13px] text-[#4b6086]">
            이미 계정이 있으신가요?{' '}
            <Link href="/auth/login" className="font-semibold text-[#137975] hover:text-[#0d605e] hover:underline">
              로그인하기
            </Link>
          </p>
        </div>

        <div className="rounded-[4px] border border-[#dce2e8] border-t-2 border-t-[#137975] bg-white p-6">
          <h1 className="mb-4 border-l-4 border-[#137975] pl-2.5 text-base font-bold text-[#17365d]">
            회원가입
          </h1>
          <form className="space-y-4" onSubmit={handleSubmit}>
            {error && (
              <div role="alert" className="rounded-[3px] border border-red-300 bg-[#fff6f5] px-3 py-2 text-[13px] text-[#b42318]">
                {error}
              </div>
            )}
            <div>
              <label htmlFor="username" className="mb-1 block text-[13px] font-semibold text-[#4b6086]">
                아이디
              </label>
              <input
                id="username"
                name="username"
                minLength={3}
                maxLength={50}
                pattern="[A-Za-z0-9_.\-]+"
                placeholder="영문·숫자·_.- 3~50자"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="block h-9 w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-sm text-[#17365d] outline-none transition placeholder:text-slate-400 focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1 block text-[13px] font-semibold text-[#4b6086]">
                비밀번호
              </label>
              <input
                id="password"
                name="password"
                type="password"
                minLength={8}
                placeholder="8자 이상"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="block h-9 w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-sm text-[#17365d] outline-none transition placeholder:text-slate-400 focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
              />
            </div>

            <div>
              <label htmlFor="confirmPassword" className="mb-1 block text-[13px] font-semibold text-[#4b6086]">
                비밀번호 확인
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                minLength={8}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="block h-9 w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-sm text-[#17365d] outline-none transition placeholder:text-slate-400 focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex h-9 w-full items-center justify-center rounded-[3px] bg-[#137975] px-4 text-[13.5px] font-semibold text-white transition-colors hover:bg-[#0d605e] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? '가입 중...' : '회원가입'}
            </button>
          </form>

          <div className="mt-4 border-t border-[#dce2e8] pt-4">
            <Link
              href="/"
              className="flex h-9 w-full items-center justify-center rounded-[3px] border border-[#bdc6d0] bg-white px-4 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/60 hover:text-[#0d605e]"
            >
              메인으로 돌아가기
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
