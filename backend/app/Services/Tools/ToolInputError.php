<?php

namespace App\Services\Tools;

use InvalidArgumentException;

/** A tool input the model got wrong; the message goes back to the model so it can try again. */
final class ToolInputError extends InvalidArgumentException {}
