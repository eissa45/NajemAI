<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Storage;

class MemoryFile extends Model
{
    protected $fillable = ['user_id', 'original_name', 'stored_path', 'extension', 'size', 'sha256'];

    protected $hidden = ['stored_path'];

    // Most text kept for one PDF, in characters.
    public const MAX_TEXT_CHARS = 1500000;

    /** Where the text of a PDF is kept, beside the file: Laravel cannot read PDFs itself. */
    public function textPath(): string
    {
        return $this->stored_path.'.txt';
    }

    /** Keeps the text the Next.js server read from a PDF, so memory search can use it. */
    public function keepText(?string $text): void
    {
        $text = trim((string) $text);
        if ($this->extension === 'pdf' && $text !== '') {
            Storage::disk('local')->put($this->textPath(), mb_substr($text, 0, self::MAX_TEXT_CHARS));
        }
    }

    /** Whether memory search can read this file: every type but a PDF that came without text. */
    public function searchable(): bool
    {
        return $this->extension !== 'pdf' || Storage::disk('local')->exists($this->textPath());
    }

    /** Removes the stored file and any text kept beside it. */
    public function removeStored(): void
    {
        Storage::disk('local')->delete([$this->stored_path, $this->textPath()]);
    }

    protected function casts(): array
    {
        return ['size' => 'integer'];
    }
}
