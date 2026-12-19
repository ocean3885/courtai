'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/AuthProvider';
import { MainLayout } from '@/components/layout';

export default function ChangePasswordPage() {
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const router = useRouter();
    const { setUser } = useAuth();

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setSuccess('');

        if (newPassword !== confirmPassword) {
            setError('새 비밀번호가 일치하지 않습니다.');
            return;
        }

        if (newPassword.length < 8) {
            setError('비밀번호는 최소 8자 이상이어야 합니다.');
            return;
        }

        setIsLoading(true);

        try {
            const res = await fetch('/api/auth/change-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ currentPassword, newPassword }),
            });

            const data = await res.json();

            if (res.ok) {
                setUser(null);
                router.refresh();
                setSuccess('비밀번호가 변경되었습니다. 다시 로그인해주세요.');
                setTimeout(() => {
                    router.push('/auth/login');
                }, 2000);
            } else {
                setError(data.error || '비밀번호 변경 중 오류가 발생했습니다.');
            }
        } catch {
            setError('서버와 통신 중 오류가 발생했습니다.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <MainLayout wide>
            <div className="mx-auto w-full max-w-lg px-4 py-6 text-[#17365d] md:px-7">
                <div className="mb-4 border-b border-[#dce2e8] pb-3">
                    <h1 className="border-l-4 border-[#137975] pl-2.5 text-xl font-bold text-[#17365d]">
                        비밀번호 변경
                    </h1>
                    <p className="mt-1 text-[13px] text-[#4b6086]">
                        계정 보안을 위해 현재 비밀번호를 확인한 뒤 새 비밀번호를 설정합니다.
                    </p>
                </div>

                <div className="rounded-[4px] border border-[#dce2e8] border-t-2 border-t-[#4b6086] bg-white p-5">
                    {error && (
                        <div role="alert" className="mb-4 rounded-[3px] border border-red-300 bg-[#fff6f5] px-3 py-2 text-[13px] text-[#b42318]">
                            {error}
                        </div>
                    )}

                    {success && (
                        <div role="status" className="mb-4 rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1] px-3 py-2 text-[13px] text-[#0d5c59]">
                            {success}
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div>
                            <label htmlFor="current-password" className="mb-1 block text-[13px] font-semibold text-[#4b6086]">
                                현재 비밀번호
                            </label>
                            <input
                                id="current-password"
                                type="password"
                                value={currentPassword}
                                onChange={(e) => setCurrentPassword(e.target.value)}
                                required
                                className="block h-9 w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-sm text-[#17365d] outline-none transition focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
                            />
                        </div>

                        <div>
                            <label htmlFor="new-password" className="mb-1 block text-[13px] font-semibold text-[#4b6086]">
                                새 비밀번호
                            </label>
                            <input
                                id="new-password"
                                type="password"
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                placeholder="8자 이상"
                                required
                                className="block h-9 w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-sm text-[#17365d] outline-none transition focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
                            />
                        </div>

                        <div>
                            <label htmlFor="confirm-password" className="mb-1 block text-[13px] font-semibold text-[#4b6086]">
                                새 비밀번호 확인
                            </label>
                            <input
                                id="confirm-password"
                                type="password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                required
                                className="block h-9 w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-sm text-[#17365d] outline-none transition focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
                            />
                        </div>

                        <div className="flex items-center gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => router.back()}
                                className="h-9 flex-1 rounded-[3px] border border-[#bdc6d0] bg-white px-4 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#f4f6f8]"
                            >
                                취소
                            </button>
                            <button
                                type="submit"
                                disabled={isLoading}
                                className="h-9 flex-[2] rounded-[3px] bg-[#137975] px-4 text-[13.5px] font-semibold text-white transition-colors hover:bg-[#0d605e] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {isLoading ? '변경 중...' : '비밀번호 변경'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </MainLayout>
    );
}
