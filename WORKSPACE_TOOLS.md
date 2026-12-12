# Workspace tools: deployment notes

Branch `workspace-tools`. Seven tools, six agent roles, six automations. Nothing here calls a paid
service: LLM calls inside automations are blocked on the server (`CostScope::zeroApi`), and no
engine falls back to a paid provider.

## What ships

| Area | Backend | Screen |
|---|---|---|
| Documents and knowledge | `DocsController`, `DocService`, `docs_*` tools | `/docs`, shared `/shared/doc/{token}` |
| Projects and tasks | `ProjectsController`, `ProjectService` | `/projects` (board, my tasks, overdue, timeline) |
| Bookings | `BookingsController`, `BookingService` | `/bookings`, public `/book/{slug}`, guest `/book/manage/{token}` |
| Recording and transcription | `RecordingsController`, `RecordingService`, `RunToolJob` | `/recordings`, shared `/shared/recording/{token}` |
| Voice studio | `VoiceController` | `/voice` |
| Image and video | existing `MediaController` + `media_generate` tool | `/image`, `/video` |
| Automations and agents | `AutomationRunner`, `AutomationsController` | `/automations`, `/inbox` |

The Next.js proxy is `src/app/api/ws/[...path]` (signed in; adds `user_id` on the server) and
`src/app/api/open/[...path]` (public booking and share links; passes the visitor address in
`X-Najem-Client-Ip` for per-visitor limits).

## Server steps (after the owner approves the deploy)

1. Back up the database and `storage/` first; keep the current release for rollback.
2. Deploy the code; keep the existing `.env` values. Add:
   ```
   NAJEM_ENGINES_DIR=/srv/najem-prod/engines
   NAJEM_ENGINES_PYTHON=/srv/najem-prod/engines/venv/bin/python
   NAJEM_ENGINES_THREADS=2          # CPU cores the engines may use
   NAJEM_ENGINES_QUEUE=engines      # only with the dedicated worker in step 5
   ```
   Leave `NAJEM_SPEECH_UNCLEARED_VOICES` unset (see Licences).
3. `php artisan migrate --force` (migrations 000102–000105 only add tables and one column).
4. Engines (CPU, free, run offline after the first download, about 2 GB of disk):
   ```
   bash engines/install.sh /srv/najem-prod/engines
   bash engines/selftest.sh /srv/najem-prod/engines
   ```
   The site offers transcription and speech only after `verified.json` says they passed.
   `ffmpeg` is optional (PyAV ships its own decoders).
5. Workers. Transcription can run for many minutes, longer than the default `retry_after` (90 s):
   ```
   php artisan queue:work --queue=engines --timeout=7500 --tries=20     # one process
   php artisan queue:work --queue=default --timeout=600                 # the existing worker
   ```
   and set `DB_QUEUE_RETRY_AFTER=7600` for the database queue. A second delivery of an engine
   job is harmless (the row's status stops it), but without the longer value it wastes a worker.
6. Cron must already run `php artisan schedule:run` every minute; it now also runs
   `najem:workspace-tick` every five minutes (daily follow-up, booking reminders, nightly
   knowledge index, recovery of stuck jobs, temp cleanup).
7. Mail: booking emails go to guests only when a meeting type has "email the guest" on and
   `MAIL_MAILER` is configured. With the default `log` mailer nothing is sent.

Rollback: switch back to the previous release and restore the database backup; the new tables
are unused by older code, so leaving them in place is also safe.

## Licences (commercial use)

| Component | Licence | Status |
|---|---|---|
| faster-whisper, CTranslate2 | MIT | allowed |
| Whisper large-v3-turbo weights (CTranslate2 conversion) | MIT | allowed |
| PyAV | BSD-3-Clause | allowed |
| piper-tts 1.3 (engine) | GPL-3.0, run as a separate server process, not distributed | allowed |
| Voice `en_US-ljspeech-medium` | LJ Speech dataset, public domain | allowed, on |
| Voice `ar_JO-kareem-medium` | training data publishes no licence | **not cleared, off** |
| Voice `en_US-lessac` | research-only licence (Blizzard 2013) | removed |

The Arabic voice is downloaded so the owner can test it, but the server refuses it
(`licence_not_cleared`) unless `NAJEM_SPEECH_UNCLEARED_VOICES=true` is set by the owner's decision.
A licence-clear Arabic voice is the open item for Arabic speech.

## Not built, and why

- Voice cloning and dubbing: need a GPU server (Chatterbox) or a paid API, and dubbing needs a
  translation model; each is the owner's decision.
- ComfyUI workflows: GPL-3.0, would run as a separate service on the GPU machine; not integrated.
  Image and video work through the existing GPU pipeline when that machine is connected.
- Live push (WebSocket) for job progress: screens poll every few seconds instead.
