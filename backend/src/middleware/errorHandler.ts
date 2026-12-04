import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../domain/errors';

interface PgDatabaseError extends Error {
  code?: string;
  constraint?: string;
  detail?: string;
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Neplatná vstupní data.',
      details: err.flatten(),
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    });
    return;
  }

  const pgErr = err as PgDatabaseError | undefined;
  if (pgErr && typeof pgErr.code === 'string') {
    if (pgErr.code === '23505') {
      res.status(409).json({
        error: 'UNIQUE_VIOLATION',
        message: 'Záznam se stejným unikátním klíčem již existuje.',
        constraint: pgErr.constraint,
      });
      return;
    }
    if (pgErr.code === '23503') {
      res.status(409).json({
        error: 'FOREIGN_KEY_VIOLATION',
        message: 'Operace porušuje referenční integritu (záznam je navázán na další data).',
        constraint: pgErr.constraint,
      });
      return;
    }
    if (pgErr.code === '23514') {
      res.status(409).json({
        error: 'CHECK_VIOLATION',
        message: 'Operace porušuje databázové omezení (např. zákaz záporných hodnot).',
        constraint: pgErr.constraint,
      });
      return;
    }
  }

  console.error('[UnhandledError]', err);
  res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'Neočekávaná chyba serveru.',
  });
}
