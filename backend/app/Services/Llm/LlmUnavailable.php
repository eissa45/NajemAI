<?php

namespace App\Services\Llm;

use RuntimeException;

/** A model could not answer. The message is for logs only, never for the user. */
final class LlmUnavailable extends RuntimeException {}
