"use client";

import { useEffect, useMemo, useState } from 'react';
import { MainLayout } from '@/components/layout';

type Role = 'ADMIN' | 'USER';

type AdminUser = {
  id: number;
  username: string;
  role: Role;
  created_at: string;
  isInitialAdmin?: boolean;
};

const roleLabels: Record<Role, string> = {
  ADMIN: '관리자',
  USER: '사용자',
};

const roleBadgeClasses: Record<Role, string> = {
  ADMIN: 'border border-[#4b6086]/30 bg-[#edf1f5] text-[#17365d]',
  USER: 'border border-[#b9d9d7] bg-[#e2f2f1] text-[#0d5c59]',
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fetchUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || '사용자 목록을 불러오지 못했습니다.');
      }
      setUsers(data.users || []);
    } catch (err: unknown) {
      setError(getErrorMessage(err, '사용자 목록을 불러오지 못했습니다.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const stats = useMemo(() => {
    const total = users.length;
    const adminNum = users.filter((u) => u.role === 'ADMIN').length;
    const userNum = users.filter((u) => u.role === 'USER').length;
    return { total, admin: adminNum, user: userNum };
  }, [users]);

  const handleUpdateRole = async (userId: number, role: Role) => {
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userId, role }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || '업데이트에 실패했습니다.');
      }
      setSuccess('권한이 업데이트되었습니다.');
      await fetchUsers();
    } catch (err: unknown) {
      setError(getErrorMessage(err, '업데이트에 실패했습니다.'));
    }
  };

  const handleDeleteUser = async (userId: number) => {
    if (!confirm('정말로 이 사용자를 삭제하시겠습니까?')) return;
    
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || '삭제에 실패했습니다.');
      }
      setSuccess('사용자가 삭제되었습니다.');
      await fetchUsers();
    } catch (err: unknown) {
      setError(getErrorMessage(err, '삭제에 실패했습니다.'));
    }
  };

  return (
    <MainLayout wide>
      <div className="case-workspace w-full max-w-6xl space-y-4 px-4 py-5 text-[#17365d] md:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dce2e8] pb-3">
          <div>
            <h1 className="border-l-4 border-[#137975] pl-2.5 text-xl font-bold text-[#17365d]">사용자 관리</h1>
            <p className="mt-1 text-[13px] text-[#4b6086]">사용자 권한 관리 및 계정 삭제</p>
          </div>
          <button
            type="button"
            onClick={fetchUsers}
            className="rounded-[3px] border border-[#bdc6d0] bg-white px-3.5 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/60 disabled:opacity-50"
            disabled={loading}
          >
            새로고침
          </button>
        </div>

        {(error || success) && (
          <div
            role={error ? 'alert' : 'status'}
            className={`rounded-[4px] border px-3.5 py-2.5 text-[13px] ${
              error
                ? 'border-red-300 bg-[#fff6f5] text-[#b42318]'
                : 'border-[#b9d9d7] bg-[#e2f2f1] text-[#0d5c59]'
            }`}
          >
            {error || success}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <StatCard label="전체 사용자" value={stats.total} accent />
          <StatCard label="관리자" value={stats.admin} />
          <StatCard label="일반 사용자" value={stats.user} />
        </div>

        <div className="overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white">
          <div className="border-b border-[#dce2e8] bg-[#f4f6f8] px-4 py-2.5">
            <p className="text-[13px] font-bold text-[#17365d]">전체 사용자 목록 ({users.length}명)</p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13.5px]">
              <thead className="border-b border-[#dce2e8] bg-[#62738b] text-white">
                <tr>
                  <HeaderCell label="아이디" />
                  <HeaderCell label="현재 역할" />
                  <HeaderCell label="역할 변경" />
                  <HeaderCell label="가입일" />
                  <HeaderCell label="관리" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dce2e8] bg-white">
                {users.length === 0 && !loading && (
                  <tr>
                    <td className="px-4 py-8 text-center text-sm text-[#4b6086]" colSpan={5}>
                      사용자가 없습니다.
                    </td>
                  </tr>
                )}
                {users.map((user) => (
                  <tr key={user.id} className="hover:bg-[#f0f8f8]">
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={user.username} />
                        <span className="font-semibold text-[#17365d]">{user.username}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className={`inline-flex rounded-[3px] px-2 py-0.5 text-xs font-semibold ${roleBadgeClasses[user.role]}`}>
                        {roleLabels[user.role]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <select
                        className="rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 py-1 text-[13px] text-[#17365d] outline-none focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1] disabled:bg-[#eef1f4] disabled:text-[#7a8ba6]"
                        value={user.role}
                        onChange={(e) => handleUpdateRole(user.id, e.target.value as Role)}
                        disabled={user.isInitialAdmin}
                      >
                        <option value="USER">사용자</option>
                        <option value="ADMIN">관리자</option>
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-[13px] text-[#4b6086] tabular-nums">
                      {new Date(user.created_at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <button
                        type="button"
                        className="rounded-[3px] border border-[#dce2e8] bg-white px-2.5 text-xs font-semibold text-[#b42318] transition-colors hover:border-[#b42318]/40 hover:bg-[#fff6f5] disabled:cursor-not-allowed disabled:opacity-35"
                        onClick={() => handleDeleteUser(user.id)}
                        disabled={user.isInitialAdmin}
                      >
                        삭제
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </MainLayout>
  );
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function HeaderCell({ label }: { label: string }) {
  return (
    <th className="px-4 py-2.5 text-left text-xs font-semibold tracking-wide text-white">
      {label}
    </th>
  );
}

function Avatar({ name }: { name: string }) {
  const initials = name?.slice(0, 1).toUpperCase() || '?';
  return (
    <div className="flex h-7 w-7 items-center justify-center rounded-[3px] bg-[#e2f2f1] text-xs font-bold text-[#0d5c59]">
      {initials}
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className={`rounded-[4px] border border-[#dce2e8] border-t-2 bg-white px-4 py-3 ${accent ? 'border-t-[#137975]' : 'border-t-[#4b6086]'}`}>
      <p className="text-xs font-semibold text-[#4b6086]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[#17365d] tabular-nums">{value}</p>
    </div>
  );
}
