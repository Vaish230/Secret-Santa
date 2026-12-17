import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import type { ApiResponse } from '@sss/shared';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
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
        JSON.stringify({ level: 'error', name: error instanceof Error ? error.name : 'Unknown' }),
      );
      return reply(500, {
        ok: false,
        error: { code: 'INTERNAL', message: 'Something went wrong.' },
      });
    }
  };
