'use client';

import { useState } from 'react';
import { Branches } from '@/components/account/Branches';
import { DailyClosing } from '@/components/account/DailyClosing';
import { FoodCost } from '@/components/account/FoodCost';

/** Branches (for the plan holder), the daily closing and the food cost, kept in step when a branch changes. */
export function ClosingsSection() {
  const [refresh, setRefresh] = useState(0);
  const [sales, setSales] = useState(0);

  return (
    <>
      <Branches onChange={() => setRefresh(n => n + 1)} />
      <DailyClosing refresh={refresh} onChange={() => setSales(n => n + 1)} />
      <FoodCost refresh={refresh + sales} />
    </>
  );
}
