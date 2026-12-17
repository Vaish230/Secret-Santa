import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
  type JWTPayload,
} from 'jose';

export interface CognitoTokenConfig {
  issuer: string;
  clientId: string;
}

const remoteKeySets = new Map<string, JWTVerifyGetKey>();

export async function verifyCognitoAccessToken(
  token: string,
  keySet: JWTVerifyGetKey,
  config: CognitoTokenConfig,
): Promise<JWTPayload> {
  const { payload } = await jwtVerify(token, keySet, { issuer: config.issuer });
  const scopes = typeof payload.scope === 'string' ? payload.scope.split(' ') : [];
  const audienceMatches = payload.aud === undefined ||
    (Array.isArray(payload.aud) ? payload.aud.includes(config.clientId) : payload.aud === config.clientId);
  if (
    payload.token_use !== 'access' ||
    payload.client_id !== config.clientId ||
    typeof payload.sub !== 'string' ||
    !scopes.includes('aws.cognito.signin.user.admin') ||
    !audienceMatches
  ) {
    throw new Error('Invalid Cognito access token.');
  }
  return payload;
}

export async function verifyRemoteCognitoAccessToken(
  token: string,
  config: CognitoTokenConfig,
): Promise<JWTPayload> {
  let keySet = remoteKeySets.get(config.issuer);
  if (!keySet) {
    keySet = createRemoteJWKSet(new URL(`${config.issuer}/.well-known/jwks.json`));
    remoteKeySets.set(config.issuer, keySet);
  }
  return verifyCognitoAccessToken(token, keySet, config);
}
