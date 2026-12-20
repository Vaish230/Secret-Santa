import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { JWTPayload } from 'jose';
import { loadEnv } from './config/env';
import { verifyRemoteCognitoAccessToken } from './modules/auth/jwt';
import { LOCAL_TEST_ACCOUNTS, localTestAccount } from './modules/auth/local-accounts';
import { assertLocalTestingConfiguration, LocalTokenService } from './modules/auth/local-token';
import { handler as meHandler } from './modules/auth/me.handler';
import { handler as eventHandler } from './modules/events/get.handler';
import { handler as manageEventsHandler } from './modules/events/manage.handler';
import { handler as matchingHandler } from './modules/events/matching.handler';
import { handler as chatHandler } from './modules/events/chat.handler';
import { handler as giftSubmissionHandler } from './modules/events/gift-submission.handler';
import { handler as giftRecommendationsHandler } from './modules/events/gift-recommendations.handler';
import { handler as revealPartyHandler } from './modules/events/reveal-party.handler';
import { handler as friendshipQuestionnaireHandler } from './modules/events/friendship-questionnaire.handler';
import { handler as participantsHandler } from './modules/events/participants.handler';
import { handler as questionnaireHandler } from './modules/events/questionnaire.handler';
import { handler as healthHandler } from './modules/health/health.handler';
import { handler as organizationsHandler } from './modules/organizations/organizations.handler';
import { handler as profileHandler } from './modules/profiles/profile.handler';
import { AppError } from './shared/http';

const env = loadEnv();
const localTestMode = env.LOCAL_TEST_MODE === '1';
if (localTestMode) assertLocalTestingConfiguration(env.STAGE, env.LOCAL_TEST_MODE, process.env.NODE_ENV);
const localTokens = localTestMode ? new LocalTokenService() : undefined;
const localDevOrigins = new Set([
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
]);

const sendJson = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
};
const pathValue = (match: RegExpMatchArray | null, index: number) =>
  decodeURIComponent(match?.[index] ?? '');

const MAX_BODY_BYTES = 1024 * 1024;
const readBody = (req: IncomingMessage): Promise<string | undefined> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        reject(new AppError(413, 'PAYLOAD_TOO_LARGE', `Request body must be ${MAX_BODY_BYTES} bytes or smaller.`));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined));
    req.on('error', reject);
  });

const authenticate = async (req: IncomingMessage) => {
  const authorization = req.headers.authorization;
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  const poolId = env.COGNITO_USER_POOL_ID;
  const clientId = env.COGNITO_CLIENT_ID;
  const region = env.AWS_REGION ?? poolId?.split('_')[0];
  const token = match?.[1];
  if (localTestMode) {
    if (!token || !localTokens) throw new Error('unauthorized');
    try {
      return await localTokens.verify(token);
    } catch (localTokenError) {
      if (env.LOCAL_COGNITO_AUTH !== '1') throw localTokenError;
    }
  }
  if (!token || !poolId || !clientId || !region) throw new Error('unauthorized');
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${poolId}`;
  return verifyRemoteCognitoAccessToken(token, { issuer, clientId });
};

const handleRequest = async (req: IncomingMessage, res: ServerResponse) => {
  const requestOrigin = req.headers.origin;
  const allowedOrigin =
    env.STAGE === 'local' &&
    requestOrigin &&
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

  const method = req.method ?? 'GET';
  const url = new URL(req.url ?? '/', 'http://localhost');
  const isLocalAccounts = method === 'GET' && url.pathname === '/__local/auth/accounts';
  const isLocalSignIn = method === 'POST' && url.pathname === '/__local/auth/sign-in';
  const isLocalSession = method === 'GET' && url.pathname === '/__local/auth/session';
  const isLocalSignOut = method === 'POST' && url.pathname === '/__local/auth/sign-out';
  if (url.pathname.startsWith('/__local/') && !localTestMode) {
    sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'Route not found.' } });
    return;
  }
  if (isLocalAccounts) {
    sendJson(res, 200, { ok: true, data: { accounts: LOCAL_TEST_ACCOUNTS.map(({ accountId, email, name }) => ({ accountId, email, name })) } });
    return;
  }
  if (isLocalSignIn) {
    const raw = await readBody(req);
    let body: unknown;
    try { body = JSON.parse(raw ?? ''); } catch { throw new AppError(400, 'INVALID_REQUEST', 'Request body must be valid JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'accountId')) {
      throw new AppError(400, 'INVALID_REQUEST', 'Choose one of the predefined local test accounts.');
    }
    const account = localTestAccount((body as { accountId?: unknown }).accountId);
    if (!account || !localTokens) throw new AppError(400, 'INVALID_LOCAL_ACCOUNT', 'Choose one of the predefined local test accounts.');
    const token = await localTokens.issue(account);
    sendJson(res, 200, { ok: true, data: { token, user: { userId: account.userId, username: account.email, email: account.email, name: account.name } } });
    return;
  }
  if (method === 'GET' && url.pathname === '/health') {
    const result = await healthHandler({} as APIGatewayProxyEventV2);
    res.writeHead(result.statusCode ?? 200, result.headers as Record<string, string>).end(result.body);
    return;
  }

  const eventPrefix = '(?:/orgs/([^/]+))?';
  const eventMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)$`));
  const manageEventMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/manage$`));
  const eventRevealMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/reveal/(start|complete)$`));
  const revealPartyMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/reveal-party(?:/(start|guess|complete|rounds/(?:next|close|reveal)))?$`));
  const friendshipQuestionnaireMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/friendship-questionnaire(?:/(responses|consent))?$`));
  const restrictionItemMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/restrictions/([^/]+)/([^/]+)$`));
  const restrictionsMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/restrictions$`));
  const matchingGenerateMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/matching/generate$`));
  const hostRematchMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/matching/host-inclusion-rematch$`));
  const matchingMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/matching$`));
  const chatMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/chat(?:/(unread|read))?$`));
  const giftSubmissionMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/gift-submission(?:/(upload-url|complete|me|rounds/\\d+))?$`));
  const giftRecommendationsMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/gift-recommendations$`));
  const assignmentMeMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/assignment/me$`));
  const participantsMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/participants(?:/([^/]+))?$`));
  const questionnaireMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/questionnaire/(definition|me)$`));
  const eventInviteMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events/([^/]+)/invite$`));
  const eventCollectionMatch = url.pathname.match(new RegExp(`^${eventPrefix}/events$`));
  const eventJoin = url.pathname === '/events/join';
  const orgMemberMatch = url.pathname.match(/^\/orgs\/([^/]+)\/members\/([^/]+)$/);
  const orgInviteMatch = url.pathname.match(/^\/orgs\/([^/]+)\/invitations\/([^/]+)$/);
  const orgSubMatch = url.pathname.match(/^\/orgs\/([^/]+)(?:\/(members|invitations))?$/);
  const isOrgsRoot = url.pathname === '/orgs' || url.pathname === '/orgs/invitations/accept';
  const isProfile = url.pathname === '/me/profile';
  const isMe = url.pathname === '/me';

  const protectedPath =
    isMe || isProfile || isOrgsRoot || isLocalSession || isLocalSignOut || Boolean(orgMemberMatch || orgInviteMatch || orgSubMatch || eventMatch || manageEventMatch || eventRevealMatch || revealPartyMatch || friendshipQuestionnaireMatch || restrictionItemMatch || restrictionsMatch || matchingGenerateMatch || hostRematchMatch || matchingMatch || chatMatch || giftSubmissionMatch || giftRecommendationsMatch || assignmentMeMatch || participantsMatch || questionnaireMatch || eventInviteMatch || eventCollectionMatch || eventJoin);
  if (!protectedPath) {
    sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'Route not found.' } });
    return;
  }

  const body = await readBody(req);

  let claims: Record<string, unknown>;
  try {
    claims = (await authenticate(req)) as Record<string, unknown>;
  } catch {
    sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'A valid sign-in is required.' } });
    return;
  }

  if (isLocalSession) {
    const email = typeof claims.email === 'string' ? claims.email : '';
    sendJson(res, 200, { ok: true, data: { user: {
      userId: String(claims.sub), username: email, ...(email ? { email } : {}), ...(typeof claims.name === 'string' ? { name: claims.name } : {}),
    } } });
    return;
  }
  if (isLocalSignOut) {
    localTokens?.revoke(claims as JWTPayload);
    sendJson(res, 200, { ok: true, data: { signedOut: true } });
    return;
  }

  const pathParameters = friendshipQuestionnaireMatch
    ? { orgId: pathValue(friendshipQuestionnaireMatch, 1), eventId: pathValue(friendshipQuestionnaireMatch, 2) }
    : revealPartyMatch
    ? { orgId: pathValue(revealPartyMatch, 1), eventId: pathValue(revealPartyMatch, 2), action: pathValue(revealPartyMatch, 3) }
    : eventRevealMatch
    ? { orgId: pathValue(eventRevealMatch, 1), eventId: pathValue(eventRevealMatch, 2), action: pathValue(eventRevealMatch, 3) }
    : restrictionItemMatch
    ? { orgId: pathValue(restrictionItemMatch, 1), eventId: pathValue(restrictionItemMatch, 2), giverUserId: pathValue(restrictionItemMatch, 3), excludedUserId: pathValue(restrictionItemMatch, 4) }
    : restrictionsMatch
      ? { orgId: pathValue(restrictionsMatch, 1), eventId: pathValue(restrictionsMatch, 2) }
      : matchingGenerateMatch
        ? { orgId: pathValue(matchingGenerateMatch, 1), eventId: pathValue(matchingGenerateMatch, 2) }
        : hostRematchMatch
          ? { orgId: pathValue(hostRematchMatch, 1), eventId: pathValue(hostRematchMatch, 2) }
        : matchingMatch
          ? { orgId: pathValue(matchingMatch, 1), eventId: pathValue(matchingMatch, 2) }
          : assignmentMeMatch
            ? { orgId: pathValue(assignmentMeMatch, 1), eventId: pathValue(assignmentMeMatch, 2) }
            : chatMatch
              ? { orgId: pathValue(chatMatch, 1), eventId: pathValue(chatMatch, 2) }
      : giftSubmissionMatch
        ? { orgId: pathValue(giftSubmissionMatch, 1), eventId: pathValue(giftSubmissionMatch, 2) }
        : giftRecommendationsMatch
          ? { orgId: pathValue(giftRecommendationsMatch, 1), eventId: pathValue(giftRecommendationsMatch, 2) }
            : questionnaireMatch
              ? { orgId: pathValue(questionnaireMatch, 1), eventId: pathValue(questionnaireMatch, 2), scope: pathValue(questionnaireMatch, 3) }
    : participantsMatch
      ? { orgId: pathValue(participantsMatch, 1), eventId: pathValue(participantsMatch, 2), ...(participantsMatch[3] ? { userId: pathValue(participantsMatch, 3) } : {}) }
    : manageEventMatch
    ? { orgId: pathValue(manageEventMatch, 1), eventId: pathValue(manageEventMatch, 2) }
    : eventInviteMatch
      ? { orgId: pathValue(eventInviteMatch, 1), eventId: pathValue(eventInviteMatch, 2) }
      : eventCollectionMatch
        ? { ...(eventCollectionMatch[1] ? { orgId: pathValue(eventCollectionMatch, 1) } : {}) }
        : eventMatch
    ? { orgId: pathValue(eventMatch, 1), eventId: pathValue(eventMatch, 2) }
    : orgMemberMatch
      ? { orgId: pathValue(orgMemberMatch, 1), userId: pathValue(orgMemberMatch, 2) }
      : orgInviteMatch
        ? { orgId: pathValue(orgInviteMatch, 1), inviteId: pathValue(orgInviteMatch, 2) }
        : orgSubMatch
          ? { orgId: pathValue(orgSubMatch, 1) }
      : null;

  const event = {
    rawPath: url.pathname,
    pathParameters,
    queryStringParameters: Object.fromEntries(url.searchParams.entries()),
    headers: req.headers as Record<string, string>,
    body,
    isBase64Encoded: false,
    requestContext: {
      http: { method },
      authorizer: { jwt: { claims } },
    },
  } as unknown as APIGatewayProxyEventV2;

  const routeHandler = isMe
    ? meHandler
    : isProfile
      ? profileHandler
      : restrictionItemMatch || restrictionsMatch || matchingGenerateMatch || hostRematchMatch || matchingMatch || assignmentMeMatch
        ? matchingHandler
        : chatMatch
          ? chatHandler
          : giftSubmissionMatch
            ? giftSubmissionHandler
            : giftRecommendationsMatch
              ? giftRecommendationsHandler
        : questionnaireMatch
          ? questionnaireHandler
        : participantsMatch
          ? participantsHandler
      : friendshipQuestionnaireMatch
        ? friendshipQuestionnaireHandler
      : revealPartyMatch
        ? revealPartyHandler
      : manageEventMatch || eventRevealMatch || eventInviteMatch || eventCollectionMatch || eventJoin
        ? manageEventsHandler
        : eventMatch
        ? eventHandler
        : organizationsHandler;

  const result = await routeHandler(event);
  res.writeHead(result.statusCode ?? 200, result.headers as Record<string, string>).end(result.body);
};

export const createLocalServer = (): Server => createServer((req, res) => {
  void handleRequest(req, res).catch((error: unknown) => {
    const appError = error instanceof AppError ? error : undefined;
    if (!(error instanceof AppError)) console.error(JSON.stringify({ level: 'error', name: error instanceof Error ? error.name : 'Unknown' }));
    sendJson(res, appError?.status ?? 500, {
      ok: false,
      error: { code: appError?.code ?? 'INTERNAL', message: appError?.message ?? 'Something went wrong.' },
    });
  });
});

export const startLocalServer = () => createLocalServer().listen(env.PORT, '127.0.0.1', () => console.log(`API on http://127.0.0.1:${env.PORT}`));
