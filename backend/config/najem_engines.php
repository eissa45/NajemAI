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
    // Queue for transcription and speech jobs. Set to "engines" when a dedicated worker runs it.
    'queue' => env('NAJEM_ENGINES_QUEUE', 'default'),

    'transcribe' => [
        'model' => env('NAJEM_WHISPER_MODEL', 'large-v3-turbo'),
        'max_minutes' => (int) env('NAJEM_TRANSCRIBE_MAX_MINUTES', 120),
        // Wall time per job: generous for CPU (measured speed is in verified.json).
        'timeout_seconds' => (int) env('NAJEM_TRANSCRIBE_TIMEOUT', 7200),
        'concurrent' => (int) env('NAJEM_TRANSCRIBE_CONCURRENT', 1),
    ],

    'speech' => [
        // A voice is offered only when the licence of its training data allows commercial use
        // ("cleared"). Others stay off unless the owner decides otherwise and sets
        // NAJEM_SPEECH_UNCLEARED_VOICES=true (for example for internal testing).
        // "engine" is the script that speaks it; "requires" the self-test result it needs.
        'voices' => [
            'ar' => ['engine' => 'silma', 'requires' => 'speech_ar', 'label_ar' => 'عربي فصيح', 'label_en' => 'Arabic (MSA)', 'cleared' => true,
                'max_chars' => (int) env('NAJEM_SILMA_MAX_CHARS', 4000),
                'licence' => 'SILMA TTS: weights Apache-2.0, code MIT, diacritizer CATT Apache-2.0. The voice is the reference recording (silma.ref_audio).'],
            'en' => ['engine' => 'piper', 'requires' => 'speech_en', 'file' => 'en_US-ljspeech-medium.onnx', 'label_ar' => 'ليندا (إنجليزي)', 'label_en' => 'Linda (English)', 'cleared' => true,
                'licence' => 'Piper voice trained on the LJ Speech dataset (public domain).'],
            'ar_kareem' => ['engine' => 'piper', 'requires' => 'speech_en', 'file' => 'ar_JO-kareem-medium.onnx', 'label_ar' => 'كريم (عربي)', 'label_en' => 'Kareem (Arabic)', 'cleared' => false,
                'licence' => 'Piper voice trained on github.com/AliMokhammad/arabicttstrain, which publishes no licence: commercial use is not granted.'],
        ],
        // Arabic voice engine. The reference recording sets the voice: replace it with a recording
        // made with the speaker's written consent (and its words in ref_text).
        'silma' => [
            'python' => env('NAJEM_SILMA_PYTHON'),
            'ref_audio' => env('NAJEM_SILMA_REF_AUDIO'),
            'ref_text' => env('NAJEM_SILMA_REF_TEXT'),
            'timeout_seconds' => (int) env('NAJEM_SILMA_TIMEOUT', 3600),
        ],
        'uncleared_voices' => (bool) env('NAJEM_SPEECH_UNCLEARED_VOICES', false),
        'max_chars' => (int) env('NAJEM_SPEECH_MAX_CHARS', 30000),
        'timeout_seconds' => (int) env('NAJEM_SPEECH_TIMEOUT', 1800),
        'concurrent' => (int) env('NAJEM_SPEECH_CONCURRENT', 2),
    ],

    // Result files (PDF, Word, PowerPoint, Excel) of the outputs box and result emails: engines/export.py.
    'export' => [
        'python' => env('NAJEM_EXPORT_PYTHON'),
        'timeout_seconds' => (int) env('NAJEM_EXPORT_TIMEOUT', 120),
        // Largest file attached to a result email; a larger one is offered as a link only.
        'attach_max_mb' => (int) env('NAJEM_EXPORT_ATTACH_MAX_MB', 8),
    ],

    'recordings' => [
        'max_mb' => (int) env('NAJEM_RECORDING_MAX_MB', 1024),
        'chunk_kb' => (int) env('NAJEM_RECORDING_CHUNK_KB', 8192),
        'mimes' => ['video/webm', 'video/mp4', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'video/quicktime'],
    ],
];
