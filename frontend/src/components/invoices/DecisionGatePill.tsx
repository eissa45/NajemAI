'use client';

import { CheckCircle2, MessageCircleWarning } from 'lucide-react';
import { NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { useT } from '@/lib/useT';
import type { Decision } from '@/types/automation';

/** ≤ threshold: green auto-pass. Above it: amber, pulsing, WhatsApp escalation to management. */
export function DecisionGatePill({ decision, thresholdAed }: { decision: Decision; thresholdAed: number }) {
  const t = useT();
  const limit = thresholdAed.toLocaleString('en-US');
  return (
    <span role="status" aria-live="polite">
      {decision === 'AUTO_PASS' ? (
        <NeuroPill tone="success" data-decision="AUTO_PASS">
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          {t('اعتماد تلقائي', 'Auto-approved')}
        </NeuroPill>
      ) : (
        <NeuroPill tone="warning" pulse data-decision="ESCALATE_WHATSAPP">
          <MessageCircleWarning className="h-4 w-4" aria-hidden />
          {t(`يتطلب تصعيد واتساب للإدارة (> ${limit} درهم)`, `Needs WhatsApp escalation to management (> AED ${limit})`)}
        </NeuroPill>
      )}
    </span>
  );
}
