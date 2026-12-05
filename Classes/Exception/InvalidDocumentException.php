<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Exception;

/**
 * The document cannot be written as it stands: it names records of another form, or misses
 * what every document has. The message says what; the API answers 400 with it.
 */
final class InvalidDocumentException extends \RuntimeException
{
    public function __construct(string $message, private readonly string $field = '')
    {
        parent::__construct($message, 1764901001);
    }

    public function getField(): string
    {
        return $this->field;
    }
}
