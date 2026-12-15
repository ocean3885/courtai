import { MainLayout } from '@/components/layout';

import './workspace.css';
import PartyForm from './PartyForm';

export default function LitigationCostsPage() {
  return (
    <MainLayout wide>
      <div className="lc-workspace">
        <div className="lc-title">
          <h1 className="text-lg font-bold text-slate-900">소송비용액확정</h1>
          <p className="text-sm text-slate-600">
            사건 자료를 입력하고 로그인한 계정에 저장할 수 있습니다.
          </p>
        </div>
        <div data-case-form>
          <PartyForm />
        </div>
      </div>
    </MainLayout>
  );
}
