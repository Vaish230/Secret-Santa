import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { expect, it, vi } from 'vitest';
import { AppError, handle } from '../src/shared/http';

const run = (error: Error) =>
  handle(async () => Promise.reject(error))({} as APIGatewayProxyEventV2);

it('returns known errors with their status', async () => {
  expect((await run(new AppError(403, 'FORBIDDEN', 'No access'))).statusCode).toBe(403);
});

it('hides details of unknown errors', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const result = await run(new Error('secret detail'));
  expect(result.statusCode).toBe(500);
  expect(result.body).not.toContain('secret detail');
});
