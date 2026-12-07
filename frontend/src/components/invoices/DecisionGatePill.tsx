import { CheckCircle2, MessageCircleWarning } from 'lucide-react';
import { NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import type { Decision } from '@/types/automation';

/** ≤ threshold: green auto-pass. Above it: amber, pulsing, WhatsApp escalation to management. */
export function DecisionGatePill({ decision, thresholdAed }: { decision: Decision; thresholdAed: number }) {
  const limit = thresholdAed.toLocaleString('en-US');
  return (
    <span role="status" aria-live="polite">
      {decision === 'AUTO_PASS' ? (
        <NeuroPill tone="success" data-decision="AUTO_PASS">
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          اعتماد تلقائي
        </NeuroPill>
      ) : (
        <NeuroPill tone="warning" pulse data-decision="ESCALATE_WHATSAPP">
          <MessageCircleWarning className="h-4 w-4" aria-hidden />
          يتطلب تصعيد واتساب للإدارة (&gt; {limit} درهم)
        </NeuroPill>
      )}
    </span>
  );
}
