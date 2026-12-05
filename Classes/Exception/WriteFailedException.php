<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Exception;

/**
 * DataHandler refused (part of) a write; the messages are its error log.
 */
final class WriteFailedException extends \RuntimeException
{
    /**
     * @param list<string> $errors
     */
    public function __construct(private readonly array $errors)
    {
        parent::__construct(implode(' ', $errors), 1764901002);
    }

    /**
     * @return list<string>
     */
    public function getErrors(): array
    {
        return $this->errors;
    }
}
