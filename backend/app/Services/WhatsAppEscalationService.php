<?php

namespace App\Services;

use App\Models\PurchaseInvoice;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Asks an executive to approve an invoice above the threshold, over the
 * WhatsApp Cloud API.
 *
 * The message carries the reference, the masked supplier name and the total;
 * never the TRN, IBAN or any line detail. Without credentials the escalation is
 * recorded as awaiting manual follow-up and nothing is sent.
 */
final class WhatsAppEscalationService
{
    public const SENT = 'sent';

    public const NOT_CONFIGURED = 'not_configured';

    public const FAILED = 'failed';

    public function __construct(private readonly PrivacyGuardService $privacy) {}

    public function configured(): bool
    {
        $config = config('najem_orchestrator.whatsapp');

        return filled($config['token']) && filled($config['phone_number_id']) && filled($config['approver']);
    }

    public function escalate(PurchaseInvoice $invoice): string
    {
        if (! $this->configured()) {
            return self::NOT_CONFIGURED;
        }

        return $this->send((string) config('najem_orchestrator.whatsapp.approver'), $this->message($invoice), ['reference' => $invoice->reference]);
    }

    /** Sends a text to the approver configured on the server. */
    public function toApprover(string $body, array $context = []): string
    {
        return $this->configured() ? $this->send((string) config('najem_orchestrator.whatsapp.approver'), $body, $context) : self::NOT_CONFIGURED;
    }

    /** Sends a text to any number, with the server's WhatsApp sender. */
    public function send(string $to, string $body, array $context = []): string
    {
        $config = config('najem_orchestrator.whatsapp');
        if (blank($config['token']) || blank($config['phone_number_id'])) {
            return self::NOT_CONFIGURED;
        }
        $url = sprintf('https://graph.facebook.com/%s/%s/messages', $config['graph_version'], $config['phone_number_id']);

        try {
            $response = Http::withToken($config['token'])
                ->timeout(15)
                ->acceptJson()
                ->post($url, [
                    'messaging_product' => 'whatsapp',
                    'to' => preg_replace('/\D/', '', $to),
                    'type' => 'text',
                    'text' => ['preview_url' => false, 'body' => mb_substr($body, 0, 4000)],
                ]);
        } catch (Throwable $e) {
            Log::warning('WhatsApp message could not be sent', $context + ['error' => class_basename($e)]);

            return self::FAILED;
        }

        if ($response->failed()) {
            Log::warning('WhatsApp message was refused', $context + ['status' => $response->status()]);

            return self::FAILED;
        }

        return self::SENT;
    }

    public function message(PurchaseInvoice $invoice): string
    {
        return implode("\n", [
            'نجم للذكاء الاصطناعي — طلب اعتماد فاتورة',
            'المرجع: '.$invoice->reference,
            'المورد: '.$this->privacy->mask($invoice->supplier_name),
            'الإجمالي شامل الضريبة: '.number_format((float) $invoice->grand_total, 2).' درهم',
            'السبب: تتجاوز حد الاعتماد التلقائي ('.number_format((int) $invoice->threshold_aed).' درهم).',
            'يرجى المراجعة والاعتماد من لوحة نجم.',
        ]);
    }
}
