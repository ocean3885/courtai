import type { Creditor, SavedListSummary, SubrogatedCreditor } from './types';

export const formatCurrency = (value: number): string => {
    return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};

export const parseCurrency = (value: string): number => {
    return parseInt(value.replace(/[^0-9]/g, '') || '0', 10);
};

export const isValidBirthDate = (birthDate: string): boolean => {
    if (!/^\d{8}$/.test(birthDate)) return false;
    const iso = `${birthDate.slice(0, 4)}-${birthDate.slice(4, 6)}-${birthDate.slice(6, 8)}`;
    const parsed = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso;
};

export const formatBirthDateDisplay = (birthDate: string): string => {
    if (!isValidBirthDate(birthDate)) return '';
    return `${birthDate.slice(0, 4)}.${birthDate.slice(4, 6)}.${birthDate.slice(6, 8)}`;
};

export const matchesSavedListSearch = (item: SavedListSummary, rawQuery: string): boolean => {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return true;
    if (item.title.toLowerCase().includes(q)) return true;
    if (item.debtorName && item.debtorName.toLowerCase().includes(q)) return true;

    const rawDate = item.updated_at || '';
    if (rawDate.toLowerCase().includes(q)) return true;
    const parsed = new Date(rawDate);
    if (!Number.isNaN(parsed.getTime())) {
        const isoDate = parsed.toISOString().slice(0, 10);
        const dotDate = isoDate.replaceAll('-', '.');
        const localDate = parsed.toLocaleDateString('ko-KR');
        if (isoDate.includes(q) || dotDate.includes(q) || localDate.includes(q)) {
            return true;
        }
    }
    return false;
};

const INTEREST_RATE_NUMBER_REGEX = /^\d{0,2}(\.\d{0,2})?$/;

export const normalizeInterestRateInput = (prevValue: string, rawNextValue: string): string | null => {
    if (rawNextValue === '') return '';

    if (prevValue === '약정' || prevValue === '연체') {
        if (prevValue.startsWith(rawNextValue)) return '';
        if (rawNextValue.includes(prevValue)) {
            const stripped = rawNextValue.replace(prevValue, '');
            return INTEREST_RATE_NUMBER_REGEX.test(stripped) ? stripped : null;
        }
    }

    return INTEREST_RATE_NUMBER_REGEX.test(rawNextValue) ? rawNextValue : null;
};

export const applyCreditorFieldUpdate = (
    c: Creditor,
    field: keyof Creditor,
    value: string | number | boolean | string[]
): Creditor => {
    if (field === 'isSubrogated') {
        if (value === true) {
            const hasData = (c.subrogatedList && c.subrogatedList.length > 0) || Boolean(c.subrogationData);
            if (!hasData) {
                return {
                    ...c,
                    isSubrogated: true,
                    subrogatedList: [{
                        id: `${Date.now()}-sub-1`,
                        number: `${c.number}-1`,
                        name: '',
                        reason: '',
                        address: '',
                        phone: '',
                        fax: '',
                        principal: 0,
                        damages: 0,
                        interest: 0,
                        interestStartDate: '',
                        interestRate: '약정',
                        baseDate: c.baseDate,
                    }],
                };
            }
            return { ...c, isSubrogated: true };
        }
        return {
            ...c,
            isSubrogated: false,
            subrogatedList: [] as SubrogatedCreditor[],
            subrogationData: undefined,
        };
    }

    if (field === 'isSecured') {
        if (value === true) {
            const currentAttachments = c.attachmentTypes || [];
            const attachmentTypes = currentAttachments.includes('1')
                ? currentAttachments
                : [...currentAttachments, '1'];
            const initialTotal = (c.principal || 0) + (c.interest || 0);
            return {
                ...c,
                isSecured: true,
                isPreferential: false,
                attachmentTypes,
                securedData: c.securedData ?? {
                    currentAmount: initialTotal,
                    expectedRepaymentAmount: 0,
                    unrepayableAmount: initialTotal,
                    securedRehabilitationAmount: 0,
                    maxAmount: 0,
                    collateralObject: '',
                    securedRightDetails: '',
                    expectedLiquidationValue: '',
                },
            };
        }
        return { ...c, isSecured: false };
    }

    if (field === 'isPreferential') {
        if (value === true) {
            return { ...c, isPreferential: true, isSecured: false };
        }
        return { ...c, isPreferential: false };
    }

    if (field === 'number') {
        const nextNumber = String(value);
        const subrogatedList = c.subrogatedList
            ? c.subrogatedList.map((s, index) => ({ ...s, number: `${nextNumber}-${index + 1}` }))
            : c.subrogatedList;
        const subrogationData = c.subrogationData
            ? { ...c.subrogationData, number: `${nextNumber}-1` }
            : c.subrogationData;
        return {
            ...c,
            number: nextNumber,
            subrogatedList,
            subrogationData,
        };
    }

    return { ...c, [field]: value } as Creditor;
};

export const removeSubrogatedFromCreditor = (c: Creditor, subId: string): Creditor => {
    const source = c.subrogatedList ?? (c.subrogationData ? [c.subrogationData] : []);
    const reindexed = source
        .filter((s) => s.id !== subId)
        .map((s, index) => ({
            ...s,
            number: `${c.number}-${index + 1}`,
        }));
    return {
        ...c,
        subrogatedList: reindexed,
        subrogationData: undefined,
        isSubrogated: reindexed.length > 0,
    };
};
