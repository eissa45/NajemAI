/** Image and Video generation on Najem's own GPU server (backend MediaController, media-service/). */

export type MediaKind = 'image' | 'video';
export type MediaStatus = 'queued' | 'submitted' | 'running' | 'completed' | 'failed';

export interface MediaJob {
  id: string;
  kind: MediaKind;
  mode: 'text' | 'image';
  prompt: string;
  aspect: string | null;
  quality: string | null;
  duration: number | null;
  status: MediaStatus;
  error: string | null;
  has_file: boolean;
  size: number | null;
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface MediaCapabilities {
  available: boolean;
  reason: 'not_configured' | 'unreachable' | null;
  image: { ready: boolean; aspects: string[] };
  video: {
    ready: boolean;
    modes: ('text' | 'image')[];
    aspects: string[];
    qualities: string[];
    durations: number[];
    sizes: Record<string, Record<string, { height: number; width: number }>> | null;
    frame_rate: number;
    max_input_mb: number;
  };
  usage: { images_today: number; videos_today: number; images_limit: number | null; videos_limit: number | null };
  server?: { engine: string | null; models: Record<string, { name: string; code?: string }> | null; gpu: { name: string; memory_total_mb: number } | null; active_jobs: number | null };
}

export const MEDIA_INPUT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const MEDIA_INPUT_MAX_BYTES = 10 * 1024 * 1024;
export const ACTIVE: MediaStatus[] = ['queued', 'submitted', 'running'];

export const isJobId = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
