import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import type { ApiResponse } from '@sss/shared';
import type { ZodType } from 'zod';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function parseJsonBody<T>(event: APIGatewayProxyEventV2, schema: ZodType<T>): T {
  const raw = event.body
    ? event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body
    : '';
  if (!raw.trim()) throw new AppError(400, 'INVALID_REQUEST', 'Request body is required.');
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw new AppError(400, 'INVALID_REQUEST', 'Request body must be valid JSON.');
  }
  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new AppError(400, 'VALIDATION_ERROR', issue?.message ?? 'Invalid request payload.');
  }
  return result.data;
}

const reply = <T>(statusCode: number, body: ApiResponse<T>): APIGatewayProxyStructuredResultV2 => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

/** Wraps a handler with the response envelope. Never logs request bodies or headers. */
export const handle =
  <T>(fn: (event: APIGatewayProxyEventV2) => Promise<T>) =>
  async (event: APIGatewayProxyEventV2) => {
    try {
      return reply(200, { ok: true, data: await fn(event) });
    } catch (error) {
      if (error instanceof AppError) {
        return reply(error.status, {
          ok: false,
          error: { code: error.code, message: error.message },
        });
      }
      console.error(
        JSON.stringify({
          level: 'error',
          name: error instanceof Error ? error.name : 'Unknown',
          ...(event.requestContext?.requestId ? { requestId: event.requestContext.requestId } : {}),
        }),
      );
      return reply(500, {
        ok: false,
        error: { code: 'INTERNAL', message: 'Something went wrong.' },
      });
    }
  };
