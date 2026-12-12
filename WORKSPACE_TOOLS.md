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
3. `php artisan migrate --force` (migrations 000101–000106 only add tables and columns).
4. Engines (CPU, free, run offline after the first download, about 6 GB of disk in all):
   ```
   apt install build-essential ffmpeg python3-dev    # needed by the Arabic voice (SILMA)
   apt install libpango-1.0-0 libpangoft2-1.0-0      # needed by the PDF result files
   bash engines/install.sh /srv/najem-prod/engines
   bash engines/selftest.sh /srv/najem-prod/engines
   ```
   The site offers each engine only after `verified.json` says it passed: `transcription`,
   `speech` (English, Piper), `speech_ar` (Arabic, SILMA) and `export` (result files).
   `SKIP_SILMA=1` skips the Arabic voice, `SKIP_EXPORT=1` the result files.
   Arabic speech on CPU takes about 5 to 6 times the length of the audio (measured with 4 threads),
   so Arabic texts are capped at 4,000 characters (`NAJEM_SILMA_MAX_CHARS`).
   The Arabic voice is set by `voices/silma-ref.wav` and its words in `voices/silma-ref.txt`. It
   starts as SILMA's bundled sample; replace both with a recording (about 8 seconds) of a speaker
   who agreed in writing, then rerun the self-test. The installer never overwrites them.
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
7. Mail. Every message comes from `noreply@najemai.ae` with the name «نجم Najem AI»
   (`config/najem_mail.php`), in Najem's light layout with the logo inside the message, never from
   the framework's default name. Mail leaves from the najemai.ae server itself (the VPS); never route
   it through the old hosting (cPanel). For inbox delivery the server signs mail with DKIM for
   najemai.ae and the domain's SPF and DKIM records name that server; the owner adds those DNS
   records at the registrar. Signing is OpenDKIM (selector `najem1`, key in
   `/etc/opendkim/keys/najemai.ae/`, never copied off the server) as a Postfix milter on
   127.0.0.1:8891; the public record to publish is `najem1._domainkey.najemai.ae` TXT, from
   `najem1.txt` beside the key.
   `NAJEM_MAIL_FROM_ADDRESS`, `NAJEM_MAIL_FROM_NAME` and `NAJEM_MAIL_REPLY_TO` change the sender.
   With the `log` mailer nothing is sent.
8. Result files. Workflow results are emailed with the result attached in the format of its kind
   (Word for contracts and minutes, Excel for invoices and tasks, PowerPoint for media, a PDF
   report for the rest), and the outputs box (`/outputs`) downloads any result in any of the four.
   Files are built on the server by `engines/export.py` and kept under
   `storage/app/workspace/<id>/outputs/`.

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
| SILMA TTS 1.0.5 (Arabic voice engine) | weights Apache-2.0, code MIT | allowed, on |
| CATT diacritizer, NeMo text processing | Apache-2.0 | allowed |
| Arabic reference voice | SILMA's bundled sample for now; replace with a consented recording | owner to supply |
| Voice `ar_JO-kareem-medium` | training data publishes no licence | **not cleared, off** |
| Voice `en_US-lessac` | research-only licence (Blizzard 2013) | removed |
| WeasyPrint (PDF result files) | BSD-3-Clause | allowed |
| python-docx, python-pptx, openpyxl (Office result files) | MIT | allowed |
| IBM Plex Sans Arabic, Montserrat (fonts in result files) | SIL Open Font License 1.1 | allowed |

The Kareem voice is downloaded so the owner can compare, but the server refuses it
(`licence_not_cleared`) unless `NAJEM_SPEECH_UNCLEARED_VOICES=true` is set by the owner's decision.
Arabic speech uses SILMA instead.

## Not built, and why

- Voice cloning and dubbing: need a GPU server (Chatterbox) or a paid API, and dubbing needs a
  translation model; each is the owner's decision.
- ComfyUI workflows: GPL-3.0, would run as a separate service on the GPU machine; not integrated.
  Image and video work through the existing GPU pipeline when that machine is connected.
- Live push (WebSocket) for job progress: screens poll every few seconds instead.
