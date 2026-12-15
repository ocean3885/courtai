'use client';

import { useState } from 'react';
import type { LitigationCostCaseData } from '@/lib/litigation-cost-validation';
import { levels, stageLevel } from './caseInput';
import { claims, createConfiguredCase, createExampleCase, setupError, templateDefaults, type Configuration } from './caseSetup';
import { examples, type CaseExample } from './examples';
import { button } from './formControls';

type Props = {
  template?: CaseExample;
  pending: boolean;
  backup: boolean;
  create: (data: LitigationCostCaseData) => boolean;
};

function show(dialog: HTMLDialogElement | null) {
  dialog?.showModal();
}

export function CaseSetup(props: Props) {
  const [open, setOpen] = useState(Boolean(props.template));
  function close() {
    setOpen(false);
    if (props.template) {
      const url = new URL(window.location.href);
      url.searchParams.delete('template');
      window.history.replaceState(null, '', url);
    }
  }
  return <>
    <button type="button" className={button} aria-haspopup="dialog" disabled={props.pending}
      onClick={() => setOpen(true)}>사건 구성</button>
    {open && <SetupDialog {...props} close={close} />}
  </>;
}

function SetupDialog({ template, pending, backup, create, close }: Props & { close: () => void }) {
  const [source, setSource] = useState(template?.id ?? '');
  const [options, setOptions] = useState(templateDefaults);
  const [config, setConfig] = useState<Configuration>({
    applicants: 1, opponents: 1, selected: ['1심'], plaintiff: '신청인측', claim: '본소만',
  });
  const [error, setError] = useState('');
  const example = examples.find(item => item.id === source);
  const sample = example?.create();
  const warning = backup ? '창을 닫고 임시 자료를 복원하거나 삭제한 뒤 진행하세요.'
    : error || (!example && setupError(config));
  function submit() {
    if (warning || pending) return;
    try {
      const data = example ? createExampleCase(example, options) : createConfiguredCase(config);
      if (create(data)) close();
    } catch (err) { setError(err instanceof Error ? err.message : '사건 구성을 확인하세요.'); }
  }
  return <dialog ref={show} role="dialog" aria-labelledby="setup-title" className="lc-examples lc-setup" onClose={close}>
    <header><h2 id="setup-title">새 사건 구성</h2><button type="button" aria-label="닫기" onClick={close}>✕</button></header>
    <div className="lc-setup-body" onChange={() => setError('')}>
      <label>구성 방식<select aria-label="구성 방식" value={source} onChange={e => { setSource(e.target.value); setOptions(templateDefaults); }}>
        <option value="">직접 구성</option>
        {examples.map(item => <option key={item.id} value={item.id}>{item.no} · {item.title}</option>)}
      </select></label>
      {sample ? <>
        <p>{sample.stages.map(stageLevel).join(' → ')} · 신청인 {sample.parties.filter(p => p.group === '신청인').length}명
          {' · '}피신청인 {sample.parties.filter(p => p.group === '피신청인').length}명
          {sample.parties.some(p => p.group === '신청외') && ` · 신청외 ${sample.parties.filter(p => p.group === '신청외').length}명`}</p>
        <fieldset><legend>예시 원본에서 가져올 항목</legend>
          {([['costs', '비용 항목'], ['orders', '부담주문·비율'], ['names', '당사자명'], ['amounts', '소가·비용 금액']] as const)
            .map(([key, text]) => <label key={key}><input type="checkbox" checked={options[key]}
              onChange={e => setOptions({ ...options, [key]: e.target.checked })} />{text}</label>)}
        </fieldset>
        <p>연습 중 수정한 내용은 가져오지 않습니다. 심급과 청구 관계를 복사하며 사건번호와 증빙은 비웁니다.
          {options.orders && ' 부담주문과 비율은 실제 판결문과 대조하세요.'}</p>
      </> : <>
        <fieldset><legend>대상 심급</legend>
          {levels.map(level => <label key={level}><input type="checkbox" checked={config.selected.includes(level)}
            onChange={e => setConfig({ ...config, selected: e.target.checked ? [...config.selected, level]
              : config.selected.filter(l => l !== level) })} />{level}</label>)}
        </fieldset>
        <div className="lc-setup-grid">
          {(['applicants', 'opponents'] as const).map(key => <label key={key}>{key === 'applicants' ? '신청인 수' : '피신청인 수'}
            <input type="number" min="1" value={config[key] || ''} onChange={e => setConfig({ ...config, [key]: Number(e.target.value) })} />
          </label>)}
          <label>본소 원고 측<select aria-label="본소 원고 측" value={config.plaintiff} onChange={e => setConfig({ ...config, plaintiff: e.target.value as Configuration['plaintiff'] })}>
            <option>신청인측</option><option>피신청인측</option></select></label>
          <label>청구 형태<select aria-label="청구 형태" value={config.claim} onChange={e => setConfig({ ...config, claim: e.target.value as Configuration['claim'] })}>
            {claims.map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        <p>선택한 심급에 전원을 등록합니다. 심급별 참여자와 신청외 당사자는 작성 화면에서 조정하세요.
          {config.claim === '일부반소' && ' 각 심급에서 반소 참여자를 지정하세요.'}
          {config.selected.includes('항소심') && config.claim !== '본소만' && ' 항소심은 기존 반소로 설정됩니다.'}</p>
      </>}
      {warning && <strong role="alert" className="text-red-800">{warning}</strong>}
    </div>
    <footer><button type="button" className={button} onClick={close}>취소</button>
      <button type="button" className="lc-primary" disabled={pending || Boolean(warning)} onClick={submit}>새 사건 작성</button></footer>
  </dialog>;
}
