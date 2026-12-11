<?php

/*
 * Image and video generation on Najem's own GPU server (media-service/ in this repository).
 * The service listens on the GPU machine's loopback; this server reaches it through the
 * najem-media-tunnel SSH unit, so the URL is local here. Nothing is sent to an outside
 * generation provider.
 */
return [
    // Unset: the Image and Video screens say generation is not set up yet.
    'url' => env('NAJEM_MEDIA_URL'),
    'token' => env('NAJEM_MEDIA_TOKEN'),

    // Jobs handed to the GPU at once. The service runs one at a time; a few more wait in its queue.
    'max_in_flight' => (int) env('NAJEM_MEDIA_MAX_IN_FLIGHT', 3),
    // Per account: unfinished jobs at once, and jobs per day (administrators are not limited).
    'max_active_per_user' => (int) env('NAJEM_MEDIA_MAX_ACTIVE_PER_USER', 2),
    'daily_images_per_user' => (int) env('NAJEM_MEDIA_DAILY_IMAGES', 30),
    'daily_videos_per_user' => (int) env('NAJEM_MEDIA_DAILY_VIDEOS', 6),
    // A job not finished after this long is marked failed (minutes).
    'job_timeout_minutes' => (int) env('NAJEM_MEDIA_JOB_TIMEOUT_MINUTES', 60),
    'max_input_kb' => 10 * 1024,
];
