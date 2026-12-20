import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { expect, it, vi } from 'vitest';
import { AppError, handle } from '../src/shared/http';

const run = (error: Error) =>
  handle(async () => Promise.reject(error))({} as APIGatewayProxyEventV2);

it('returns known errors with their status', async () => {
  expect((await run(new AppError(403, 'FORBIDDEN', 'No access'))).statusCode).toBe(403);
});

it('hides details of unknown errors and logs the API Gateway request ID', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const event = { requestContext: { requestId: 'request-123' } } as APIGatewayProxyEventV2;
  const result = await handle(async () => Promise.reject(new Error('secret detail')))(event);
  expect(result.statusCode).toBe(500);
  expect(result.body).not.toContain('secret detail');
  expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toEqual({
    level: 'error',
    name: 'Error',
    requestId: 'request-123',
  });
  expect(log.mock.calls[0]?.[0]).not.toContain('secret detail');
});
