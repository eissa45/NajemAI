<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Legal questions now use the organisation's memory on the cloud models, not the local model
 * (NAJEM_LEGAL_ROUTE). Plans keep their features as text, so the one line that still promised
 * the local model is renamed wherever it appears unchanged. A line an administrator rewrote is left alone.
 */
return new class extends Migration
{
    private const OLD = 'السياق القانوني على النموذج المحلي';

    private const NEW = 'الأسئلة القانونية مع ذاكرة المنشأة';

    public function up(): void
    {
        $this->swap(self::OLD, self::NEW);
    }

    public function down(): void
    {
        $this->swap(self::NEW, self::OLD);
    }

    private function swap(string $from, string $to): void
    {
        if (! Schema::hasTable('najem_plans')) {
            return;
        }
        foreach (DB::table('najem_plans')->get(['id', 'features']) as $plan) {
            $features = json_decode((string) $plan->features, true);
            if (! is_array($features) || ! in_array($from, $features, true)) {
                continue;
            }
            $features = array_map(fn ($line) => $line === $from ? $to : $line, $features);
            DB::table('najem_plans')->where('id', $plan->id)->update(['features' => json_encode($features, JSON_UNESCAPED_UNICODE)]);
        }
    }
};
