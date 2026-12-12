'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';
import { fmtDuration, pub } from '@/lib/workspace/client';
import { DocBody, Empty, useWsT } from './ui';

/** A document or a recording opened from a share link: read-only, until the link expires. */
export function SharedItem({ kind, token }: { kind: 'doc' | 'recording'; token: string }) {
  const { t } = useWsT();
  const [data, setData] = useState<null | { title: string; content?: unknown; kind?: string; transcript?: { text: string; segments: { start: number; text: string }[] } | null }>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    pub<typeof data>(kind === 'doc' ? `docs/shared/${token}` : `recordings/shared/${token}`).then(setData).catch(() => setMissing(true));
  }, [kind, token]);

  if (missing) return <Empty>{t('الرابط غير صالح أو انتهت صلاحيته.', 'The link is not valid or has expired.')}</Empty>;
  if (!data) return <p className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-mist" aria-label={t('يُحمّل', 'Loading')} /></p>;
  return (
    <NeuroCard className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{data.title}</h1>
      {kind === 'doc' ? <DocBody doc={data.content as never} /> : (
        <>
          {data.kind === 'screen'
            ? <video controls preload="metadata" src={`/api/open/recordings/shared/${token}/file`} className="w-full rounded-[14px] bg-black" />
            : <audio controls preload="metadata" src={`/api/open/recordings/shared/${token}/file`} className="w-full" />}
          {data.transcript && (
            <ol className="flex flex-col gap-1 text-sm leading-7">
              {data.transcript.segments.map((s, i) => <li key={i} className="flex gap-3"><span className="shrink-0 font-mono text-xs text-mist" dir="ltr">{fmtDuration(s.start)}</span><span>{s.text}</span></li>)}
            </ol>
          )}
        </>
      )}
    </NeuroCard>
  );
}
