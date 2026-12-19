import { emptyAuctionCaseV2, validateGuidedCase, validateLiveCase, type AuctionCaseV2 } from '../auction-distribution-v2';
import { newRules } from './rules';

export type StoredReport = {
  ruleVersion: string;
  catalogRevision?: number;
  draft?: { distributed: string; payouts?: { name: string; amount: string }[] };
};
export type IntakeRecord = { data: AuctionCaseV2; report?: StoredReport };

export function readIntakeRecord(value: unknown): IntakeRecord | undefined {
  if (!value || typeof value !== 'object') return;
  if ('version' in value && value.version === 3) {
    if (
      !('input' in value) ||
      !validateGuidedCase(value.input) ||
      !value.input.rules ||
      !('snapshot' in value) ||
      !value.snapshot ||
      typeof value.snapshot !== 'object'
    )
      return;
    const report = value.snapshot as StoredReport;
    if (
      typeof report.ruleVersion !== 'string' ||
      (report.draft &&
        (!/^\d+$/.test(report.draft.distributed) ||
          (report.draft.payouts !== undefined &&
            (!Array.isArray(report.draft.payouts) ||
              report.draft.payouts.some((p) => !p || typeof p.name !== 'string' || !/^\d+$/.test(p.amount))))))
    )
      return;
    return { data: value.input, report };
  }
  if (validateLiveCase(value)) {
    const candidate: AuctionCaseV2 = { ...value, editor: 'unified', rules: newRules() };
    return validateGuidedCase(candidate) ? { data: candidate } : undefined;
  }
  if (validateGuidedCase(value) && !value.rules) return { data: { ...value, editor: 'guided' } };
}

export function stripSample(data: AuctionCaseV2): AuctionCaseV2 {
  if (!data.rules?.sample && data.exampleNumber === undefined) return data;
  const next: AuctionCaseV2 = { ...data };
  delete next.exampleNumber;
  if (next.rules?.sample !== undefined) {
    const rest = { ...next.rules };
    delete rest.sample;
    next.rules = rest;
  }
  return next;
}

export function newIntake(): AuctionCaseV2 {
  return { ...emptyAuctionCaseV2(), editor: 'unified', rules: newRules() };
}

export function intakeSave(data: AuctionCaseV2, revision?: number) {
  if (data.rules) {
    if (!revision || !validateGuidedCase(data)) return;
    return { version: 3, input: data, catalogRevision: revision };
  }
  if (data.editor === 'guided') return validateGuidedCase(data) ? data : undefined;
  return validateLiveCase(data) ? { ...data, editor: 'live' } : undefined;
}
