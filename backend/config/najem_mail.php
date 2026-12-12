<?php

/*
 * Who Najem's messages come from. The mailbox noreply@najemai.ae is created on the najemai.ae mail
 * host; the server sends through it (MAIL_MAILER=smtp, MAIL_HOST, MAIL_USERNAME, MAIL_PASSWORD in the
 * server environment, set by the owner). The framework's own MAIL_FROM_* values are not used, so
 * no message ever arrives from "Laravel" or an example address.
 */
return [
    'from_address' => env('NAJEM_MAIL_FROM_ADDRESS', 'noreply@najemai.ae'),
    'from_name' => env('NAJEM_MAIL_FROM_NAME', 'نجم Najem AI'),
    // Replies to a no-reply address go nowhere; set this to a monitored inbox to receive them.
    'reply_to' => env('NAJEM_MAIL_REPLY_TO'),
    'site_url' => env('NAJEM_SITE_URL', env('APP_FRONTEND_URL', 'https://najemai.ae')),
];
