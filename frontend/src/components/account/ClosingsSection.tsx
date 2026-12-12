'use client';

import { useState } from 'react';
import { Branches } from '@/components/account/Branches';
import { DailyClosing } from '@/components/account/DailyClosing';

/** Branches (for the plan holder) and the daily closing card, kept in step when a branch changes. */
export function ClosingsSection() {
  const [refresh, setRefresh] = useState(0);

  return (
    <>
      <Branches onChange={() => setRefresh(n => n + 1)} />
      <DailyClosing refresh={refresh} />
    </>
  );
}
