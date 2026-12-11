<?php

namespace App\Services\Tools\Registry;

/** A group of tools (documents, projects, bookings, ...) registered in config/najem_tools.php. */
interface ToolModule
{
    /** @return list<ToolSpec> */
    public function tools(): array;
}
