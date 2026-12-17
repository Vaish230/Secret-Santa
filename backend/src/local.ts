import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { loadEnv } from './config/env';
import { handler as meHandler } from './modules/auth/me.handler';
import { verifyRemoteCognitoAccessToken } from './modules/auth/jwt';
import { handler as organizationHandler } from './modules/organizations/get.handler';
import { handler as eventHandler } from './modules/events/get.handler';
import { handler as healthHandler } from './modules/health/health.handler';

try {
  process.loadEnvFile();
} catch {
  // .env is optional. Protected routes stay closed until Cognito is configured.
}
const env = loadEnv();
const localDevOrigins = new Set([
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
]);

const sendJson = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
};
const pathValue = (match: RegExpMatchArray | null, index: number) => decodeURIComponent(match?.[index] ?? '');

const authenticate = async (req: IncomingMessage) => {
  const authorization = req.headers.authorization;
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  const poolId = env.COGNITO_USER_POOL_ID;
  const clientId = env.COGNITO_CLIENT_ID;
  const region = env.AWS_REGION ?? poolId?.split('_')[0];
  const token = match?.[1];
  if (!token || !poolId || !clientId || !region) throw new Error('unauthorized');
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${poolId}`;
  return verifyRemoteCognitoAccessToken(token, { issuer, clientId });
};

createServer(async (req, res) => {
  const requestOrigin = req.headers.origin;
  const allowedOrigin = env.STAGE === 'local' && requestOrigin &&
    (requestOrigin === env.ALLOWED_ORIGIN || localDevOrigins.has(requestOrigin))
    ? requestOrigin
    : env.ALLOWED_ORIGIN;
  res.setHeader('access-control-allow-origin', allowedOrigin);
  res.setHeader('vary', 'Origin');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('access-control-allow-headers', 'authorization,content-type');
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }

  const url = new URL(req.url ?? '/', 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/health') {
    const result = await healthHandler({} as APIGatewayProxyEventV2);
    res.writeHead(result.statusCode ?? 200, result.headers as Record<string, string>).end(result.body);
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'Route not found.' } });
    return;
  }

  const organizationMatch = url.pathname.match(/^\/orgs\/([^/]+)$/);
  const eventMatch = url.pathname.match(/^\/orgs\/([^/]+)\/events\/([^/]+)$/);
  const protectedPath = url.pathname === '/me' || organizationMatch || eventMatch;
  if (!protectedPath) {
    sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'Route not found.' } });
    return;
  }

  let claims: Record<string, unknown>;
  try {
    claims = (await authenticate(req)) as Record<string, unknown>;
  } catch {
    sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'A valid sign-in is required.' } });
    return;
  }

  const event = {
    rawPath: url.pathname,
    pathParameters: organizationMatch
      ? { orgId: pathValue(organizationMatch, 1) }
      : eventMatch
        ? { orgId: pathValue(eventMatch, 1), eventId: pathValue(eventMatch, 2) }
        : null,
    queryStringParameters: Object.fromEntries(url.searchParams.entries()),
    headers: req.headers as Record<string, string>,
    requestContext: { authorizer: { jwt: { claims } } },
  } as unknown as APIGatewayProxyEventV2;

  const routeHandler = url.pathname === '/me'
    ? meHandler
    : organizationMatch
      ? organizationHandler
      : eventHandler;
  const result = await routeHandler(event);
  res.writeHead(result.statusCode ?? 200, result.headers as Record<string, string>).end(result.body);
}).listen(env.PORT, () => console.log(`API on http://localhost:${env.PORT}`));
