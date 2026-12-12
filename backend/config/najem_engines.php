<?php

/*
 * Najem's local engines. CPU engines (transcription, speech) run on Najem's own server as separate
 * processes from engines/; the GPU engines (image, video) are the media service (najem_media.php).
 * An engine is offered only after engines/selftest.sh has run it for real and written verified.json.
 */
return [
    'dir' => env('NAJEM_ENGINES_DIR'),
    'python' => env('NAJEM_ENGINES_PYTHON'),
    'threads' => (int) env('NAJEM_ENGINES_THREADS', 4),

    'transcribe' => [
        'model' => env('NAJEM_WHISPER_MODEL', 'large-v3-turbo'),
        'max_minutes' => (int) env('NAJEM_TRANSCRIBE_MAX_MINUTES', 120),
        // Wall time per job: generous for CPU (measured speed is in verified.json).
        'timeout_seconds' => (int) env('NAJEM_TRANSCRIBE_TIMEOUT', 7200),
        'concurrent' => (int) env('NAJEM_TRANSCRIBE_CONCURRENT', 1),
    ],

    'speech' => [
        'voices' => [
            'ar' => ['file' => 'ar_JO-kareem-medium.onnx', 'label_ar' => 'كريم (عربي)', 'label_en' => 'Kareem (Arabic)'],
            'en' => ['file' => 'en_US-lessac-medium.onnx', 'label_ar' => 'ليساك (إنجليزي)', 'label_en' => 'Lessac (English)'],
        ],
        'max_chars' => (int) env('NAJEM_SPEECH_MAX_CHARS', 30000),
        'timeout_seconds' => (int) env('NAJEM_SPEECH_TIMEOUT', 1800),
        'concurrent' => (int) env('NAJEM_SPEECH_CONCURRENT', 2),
    ],

    'recordings' => [
        'max_mb' => (int) env('NAJEM_RECORDING_MAX_MB', 1024),
        'chunk_kb' => (int) env('NAJEM_RECORDING_CHUNK_KB', 8192),
        'mimes' => ['video/webm', 'video/mp4', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'video/quicktime'],
    ],
];
