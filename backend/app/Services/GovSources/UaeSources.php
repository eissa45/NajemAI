<?php

namespace App\Services\GovSources;

use App\Services\Docs\ArabicText;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Official UAE government sources for Najem Bot (config/uae_sources.php): which entity answers a
 * question, and the text of an official page, read live from the entity's own site.
 *
 * Only the listed government domains can be read: https only, every redirect checked again, and
 * hosts that resolve to private or reserved addresses refused, so the tool can never be turned
 * against Najem's own network. Pages are kept for six hours.
 */
class UaeSources
{
    private const MAX_BYTES = 2_000_000;

    private const MAX_TEXT = 12_000;

    private const TIMEOUT = 12;

    /** @return list<array{domain: string, ar: string, en: string, scope: string, topics: list<string>}> */
    public function all(): array
    {
        return config('uae_sources', []);
    }

    /** The registered source a URL belongs to, or null when it is not an official listed domain. */
    public function sourceOf(string $url): ?array
    {
        $parts = parse_url($url);
        if (($parts['scheme'] ?? '') !== 'https' || empty($parts['host']) || isset($parts['user']) || isset($parts['port']) && (int) $parts['port'] !== 443) {
            return null;
        }
        $host = strtolower(rtrim($parts['host'], '.'));
        $best = null;
        foreach ($this->all() as $source) {
            $domain = $source['domain'];
            if ($host === $domain || $host === 'www.'.$domain || str_ends_with($host, '.'.$domain)) {
                // The most specific listing wins (dlp.dubai.gov.ae over dubai.gov.ae).
                if ($best === null || strlen($domain) > strlen($best['domain'])) {
                    $best = $source;
                }
            }
        }

        return $best;
    }

    /**
     * The entities most likely to answer a question, by their topic words.
     *
     * @return list<array{domain: string, ar: string, en: string, scope: string, url: string}>
     */
    public function relevant(string $question, int $limit = 6): array
    {
        $text = ArabicText::fold($question);
        $scores = [];
        foreach ($this->all() as $i => $source) {
            $score = 0;
            foreach ($source['topics'] as $topic) {
                if (str_contains($text, ArabicText::fold($topic))) {
                    $score += mb_strlen($topic) > 6 ? 3 : 2;
                }
            }
            if ($score > 0) {
                $scores[$i] = $score;
            }
        }
        arsort($scores);
        $out = [];
        foreach (array_slice(array_keys($scores), 0, $limit) as $i) {
            $s = $this->all()[$i];
            $out[] = ['domain' => $s['domain'], 'ar' => $s['ar'], 'en' => $s['en'], 'scope' => $s['scope'], 'url' => 'https://'.$s['domain'].'/'];
        }

        // Nothing matched: the official portal and the federal legislation platform cover most questions.
        return $out !== [] ? $out : array_map(
            fn (array $s) => ['domain' => $s['domain'], 'ar' => $s['ar'], 'en' => $s['en'], 'scope' => $s['scope'], 'url' => 'https://'.$s['domain'].'/'],
            array_values(array_filter($this->all(), fn ($s) => in_array($s['domain'], ['u.ae', 'uaelegislation.gov.ae'], true))),
        );
    }

    /**
     * An official page as plain text.
     *
     * @return array{url: string, title: string, text: string, source: string, source_en: string}|array{error: string}
     */
    public function fetch(string $url): array
    {
        $url = trim($url);
        if ($this->sourceOf($url) === null) {
            return ['error' => 'Only official UAE government sites from the list can be read. Use uae_gov_directory to find the right one.'];
        }

        return Cache::remember('uae-source:'.sha1($url), now()->addHours(6), function () use ($url) {
            $current = $url;
            try {
                for ($hop = 0; $hop < 4; $hop++) {
                    $source = $this->sourceOf($current);
                    if ($source === null || ! $this->publicHost((string) parse_url($current, PHP_URL_HOST))) {
                        return ['error' => 'The page moved to a site that is not on the official list.'];
                    }
                    $response = Http::withHeaders(['User-Agent' => 'NajemBot/1.0 (+https://najemai.ae)', 'Accept' => 'text/html,application/xhtml+xml,text/plain', 'Accept-Language' => 'ar,en;q=0.8'])
                        ->withOptions(['allow_redirects' => false, 'stream' => false])
                        ->timeout(self::TIMEOUT)->connectTimeout(6)
                        ->get($current);
                    if ($response->redirect()) {
                        $next = (string) $response->header('Location');
                        $current = str_starts_with($next, '/') ? 'https://'.parse_url($current, PHP_URL_HOST).$next : $next;

                        continue;
                    }
                    if (! $response->successful()) {
                        return ['error' => 'The official page could not be read (HTTP '.$response->status().').'];
                    }
                    $type = strtolower((string) $response->header('Content-Type'));
                    if ($type !== '' && ! str_contains($type, 'html') && ! str_contains($type, 'text/plain')) {
                        return ['error' => 'This page is a file, not a web page; give the person its link instead.'];
                    }
                    $body = substr($response->body(), 0, self::MAX_BYTES);
                    [$title, $text] = $this->toText($body);
                    if (mb_strlen($text) < 40) {
                        return ['error' => 'The page has no readable text (it may need a browser). Give the person its link instead.'];
                    }

                    return ['url' => $current, 'title' => $title, 'text' => mb_substr($text, 0, self::MAX_TEXT), 'source' => $source['ar'], 'source_en' => $source['en']];
                }
            } catch (Throwable) {
                return ['error' => 'The official site did not answer in time.'];
            }

            return ['error' => 'Too many redirects.'];
        });
    }

    /** A host is read only when every address it resolves to is public. */
    protected function publicHost(string $host): bool
    {
        $ips = @gethostbynamel($host) ?: [];
        if ($ips === []) {
            return false;
        }
        foreach ($ips as $ip) {
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
                return false;
            }
        }

        return true;
    }

    /** @return array{0: string, 1: string} the page title and its readable text */
    public function toText(string $html): array
    {
        if (! mb_check_encoding($html, 'UTF-8')) {
            $html = mb_convert_encoding($html, 'UTF-8', 'Windows-1256,ISO-8859-1');
        }
        $title = preg_match('/<title[^>]*>(.*?)<\/title>/is', $html, $m) ? trim(html_entity_decode(strip_tags($m[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8')) : '';
        $html = preg_replace('/<(script|style|noscript|svg|nav|footer|header|form|iframe)\b[^>]*>.*?<\/\1>/is', ' ', $html) ?? $html;
        $html = preg_replace('/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/i', "\n", $html) ?? $html;
        $text = html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = preg_replace(['/[ \t\x{00A0}]+/u', '/\n\s*\n+/u'], [' ', "\n"], $text) ?? $text;

        return [mb_substr($title, 0, 200), trim($text)];
    }
}
