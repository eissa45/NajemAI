<?php

return [

    /*
     * Shared secret for /api/v1. The Next.js BFF sends it as a bearer token from
     * the server side only; it never reaches the browser. When it is empty the
     * API answers only in the local and testing environments.
     */
    'api_token' => env('NAJEM_ORCHESTRATOR_TOKEN'),

    // The sovereign local model used for judicial and legal prompts.
    'ollama' => [
        'base_url' => rtrim((string) env('OLLAMA_BASE_URL', 'http://127.0.0.1:11434'), '/'),
        'model' => env('OLLAMA_COURT_MODEL', 'uae-court'),
        'timeout' => (int) env('OLLAMA_TIMEOUT', 120),
    ],

    // Invoices above this total (AED, VAT included) need executive approval.
    'approval_threshold_aed' => (int) env('NAJEM_APPROVAL_THRESHOLD_AED', 50000),

    'vat_rate_percent' => 5,

    // VAT added to a plan's price at checkout. Set to 0 if the business is not VAT registered.
    'plan_vat_percent' => (float) env('NAJEM_PLAN_VAT_PERCENT', 5),

    // Ziina payment gateway. The token is normally set from the admin panel instead.
    'ziina' => [
        'base_url' => env('ZIINA_API_BASE', 'https://api-v2.ziina.com/api'),
        'token' => env('ZIINA_API_TOKEN'),
    ],

    /*
     * WhatsApp Cloud API credentials for executive approvals. Until all three are
     * set, an escalation is recorded as awaiting manual follow-up and nothing is sent.
     */
    'whatsapp' => [
        'token' => env('WHATSAPP_ESCALATION_TOKEN'),
        'phone_number_id' => env('WHATSAPP_ESCALATION_PHONE_NUMBER_ID'),
        'approver' => env('WHATSAPP_ESCALATION_APPROVER'),
        'graph_version' => env('WHATSAPP_GRAPH_VERSION', 'v21.0'),
    ],
];
