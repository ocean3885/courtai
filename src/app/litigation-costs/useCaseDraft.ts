'use client';

import { useRef, useState } from 'react';
import { type Cost, type Party, type Stage } from './caseInput';

// Draft state is separate from request status, dialogs and calculation results.
export function useCaseDraft(initialParties: Party[], createStages: () => Stage[], initialCosts: Cost[] = []) {
  const [court, setCourt] = useState('');
  const [caseNumber, setCaseNumber] = useState('');
  const [applicationDate, setApplicationDate] = useState('');
  const [parties, setParties] = useState<Party[]>(initialParties);
  const [stages, setStages] = useState<Stage[]>(createStages);
  const [pane, setPane] = useState('all');
  const positions = useRef<Record<string, number>>({});
  const [applicationCosts, setApplicationCosts] = useState<Cost[]>(initialCosts);
  return { court, setCourt, caseNumber, setCaseNumber, applicationDate, setApplicationDate,
    parties, setParties, stages, setStages, pane, setPane,
    positions, applicationCosts, setApplicationCosts };
}
