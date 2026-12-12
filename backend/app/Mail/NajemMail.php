<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Attachment;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

/**
 * Every message Najem sends, in one layout: Najem's light identity, right to left, the logo inside
 * the message (no remote image to block), a plain-text part, and an optional result file.
 * Sent from Najem's own address (config najem_mail), never from the framework's default name.
 */
class NajemMail extends Mailable
{
    use Queueable;

    /**
     * @param  array{label: string, url: string}|null  $button
     * @param  array{path: string, name: string, mime: string}|null  $file
     */
    public function __construct(
        public string $mailSubject,
        public string $heading,
        public string $lead = '',
        public string $resultText = '',
        public ?string $status = null,
        public string $statusTone = 'done',
        public ?array $button = null,
        public ?array $file = null,
        public string $note = '',
    ) {}

    public static function fromAddress(): Address
    {
        $address = (string) config('najem_mail.from_address');
        $name = (string) config('najem_mail.from_name');

        return new Address($address, $name);
    }

    public function envelope(): Envelope
    {
        $reply = config('najem_mail.reply_to');

        return new Envelope(
            from: self::fromAddress(),
            replyTo: $reply ? [new Address((string) $reply, (string) config('najem_mail.from_name'))] : [],
            subject: $this->mailSubject,
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'mail.najem',
            text: 'mail.najem-text',
            with: [
                'bodyHtml' => MailMarkdown::toHtml($this->resultText),
                'bodyText' => MailMarkdown::toText($this->resultText),
                'logo' => resource_path('mail/najem-lockup.png'),
                'site' => rtrim((string) config('najem_mail.site_url'), '/'),
            ],
        );
    }

    /** @return list<Attachment> */
    public function attachments(): array
    {
        return $this->file ? [Attachment::fromPath($this->file['path'])->as($this->file['name'])->withMime($this->file['mime'])] : [];
    }
}
