<?php

namespace App\Services\Engines;

use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Cache;

/**
 * Najem's CPU engines (engines/ in the repository, installed with engines/install.sh). An engine
 * counts as available only when its files are in place and engines/selftest.sh recorded a real
 * run in verified.json; otherwise screens and agents say it needs setup, never a fake result.
 */
class Engines
{
    public function dir(): ?string
    {
        $dir = config('najem_engines.dir');

        return $dir && is_dir($dir) ? rtrim($dir, '/') : null;
    }

    /** SILMA's own Python (its own environment), by default beside the engines. */
    public function silmaPython(): ?string
    {
        $dir = $this->dir();

        return config('najem_engines.speech.silma.python') ?: ($dir ? "$dir/silma-venv/bin/python" : null);
    }

    /** The result-file engine's own Python (WeasyPrint and the Office writers), by default beside the engines. */
    public function exportPython(): ?string
    {
        $dir = $this->dir();

        return config('najem_engines.export.python') ?: ($dir ? "$dir/export-venv/bin/python" : null);
    }

    /** @return array{audio: ?string, text: ?string} The recording that sets the Arabic voice, and its words. */
    public function silmaReference(): array
    {
        $dir = $this->dir();

        return [
            'audio' => config('najem_engines.speech.silma.ref_audio') ?: ($dir ? "$dir/voices/silma-ref.wav" : null),
            'text' => config('najem_engines.speech.silma.ref_text') ?: ($dir ? "$dir/voices/silma-ref.txt" : null),
        ];
    }

    /** @return array{transcription: bool, speech: bool, speech_en: bool, speech_ar: bool, verified: ?array} */
    public function status(): array
    {
        return Cache::remember('najem-engines-status', 60, function () {
            $dir = $this->dir();
            $python = config('najem_engines.python');
            $verified = $dir && is_file("$dir/verified.json") ? json_decode((string) file_get_contents("$dir/verified.json"), true) : null;
            $ready = $dir && $python && is_executable($python);

            $silma = $this->silmaPython();
            $ref = $this->silmaReference();
            $en = $ready && is_file("$dir/speak.py") && ($verified['speech'] ?? false);
            $ar = $dir && $silma && is_executable($silma) && is_file("$dir/speak_silma.py") && is_file((string) $ref['audio']) && is_file((string) $ref['text'])
                && ($verified['speech_ar'] ?? false);

            return [
                'transcription' => $ready && is_file("$dir/transcribe.py") && ($verified['transcription'] ?? false),
                'speech' => $en || $ar, // at least one voice can speak
                'speech_en' => $en,
                'speech_ar' => $ar,
                'export' => $dir && ($x = $this->exportPython()) && is_executable($x) && is_file("$dir/export.py") && ($verified['export'] ?? false),
                'verified' => $verified ? array_intersect_key($verified, array_flip(['speak_seconds', 'transcribe_seconds', 'speech_ar_seconds'])) : null,
            ];
        });
    }

    public function available(string $engine): bool
    {
        return (bool) ($this->status()[$engine] ?? false);
    }

    /**
     * Runs an engine script; $onProgress gets 0..1 from the lines it prints.
     *
     * @param  list<string>  $args
     * @return array{ok: bool, exit: ?int, error: string}
     */
    public function run(string $script, array $args, int $timeout, ?callable $onProgress = null, ?callable $cancelled = null, ?string $python = null): array
    {
        $dir = $this->dir();
        $command = [$python ?? config('najem_engines.python'), "$dir/$script", ...$args];
        $process = Process::timeout($timeout)->env([
            'NAJEM_ENGINE_THREADS' => (string) config('najem_engines.threads'),
            'NAJEM_ENGINE_MODELS' => "$dir/models",
            'HF_HUB_OFFLINE' => '1',
            'OMP_NUM_THREADS' => (string) config('najem_engines.threads'),
            // SILMA's cached model, vocoder and diacritizer (written once by install.sh).
            'HF_HOME' => "$dir/silma-cache/hf",
            'CACHED_PATH_CACHE_ROOT' => "$dir/silma-cache/cached_path",
            'NAJEM_SILMA_CACHE' => "$dir/silma-cache/hub",
            // Python libraries need a home folder; a web server or service may start without one.
            'HOME' => getenv('HOME') ?: "$dir/silma-cache",
        ])->start($command, function (string $type, string $output) use ($onProgress) {
            if ($type === 'out' && $onProgress) {
                foreach (explode("\n", $output) as $line) {
                    $data = json_decode(trim($line), true);
                    if (is_array($data) && isset($data['progress'])) {
                        $onProgress((float) $data['progress']);
                    }
                }
            }
        });

        while ($process->running()) {
            if ($cancelled && $cancelled()) {
                $process->signal(SIGTERM);

                return ['ok' => false, 'exit' => null, 'error' => 'cancelled'];
            }
            usleep(500_000);
        }
        $result = $process->wait();

        return ['ok' => $result->successful(), 'exit' => $result->exitCode(), 'error' => mb_substr(trim($result->errorOutput()), -300)];
    }
}
