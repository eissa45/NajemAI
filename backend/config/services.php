<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    // Zoho Books: a server-side OAuth client (Zoho API Console, "Server-based Applications", with
    // multi-DC enabled). Its secret never reaches the browser. The redirect URI is the BFF route
    // /api/integrations/zoho/callback and must match the one registered with Zoho exactly.
    'zoho_books' => [
        'client_id' => env('ZOHO_BOOKS_CLIENT_ID'),
        'client_secret' => env('ZOHO_BOOKS_CLIENT_SECRET'),
        'redirect_uri' => env('ZOHO_BOOKS_REDIRECT_URI', 'https://najemai.ae/api/integrations/zoho/callback'),
    ],

    // Foodics point of sale: an OAuth app that the Foodics team creates (support@foodics.com) with the
    // scopes to read orders. Its secret never reaches the browser. The redirect URI is the BFF route
    // /api/integrations/foodics/callback and must match the one registered with Foodics exactly.
    'foodics' => [
        'client_id' => env('FOODICS_CLIENT_ID'),
        'client_secret' => env('FOODICS_CLIENT_SECRET'),
        'redirect_uri' => env('FOODICS_REDIRECT_URI', 'https://najemai.ae/api/integrations/foodics/callback'),
        'sandbox' => (bool) env('FOODICS_SANDBOX', false),
        'pause_ms' => (int) env('FOODICS_PAUSE_MS', 700),
    ],

];
