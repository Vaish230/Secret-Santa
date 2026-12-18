import { randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import { localTestAccount, type LocalTestAccount } from './local-accounts';

const LOCAL_ISSUER = 'secret-santa-sorted-local';
const LOCAL_AUDIENCE = 'secret-santa-sorted-local-api';
export const LOCAL_TOKEN_TTL_SECONDS = 60 * 60;

export const assertLocalTestingConfiguration = (stage: string | undefined, enabled: string | undefined, nodeEnv: string | undefined) => {
  if (enabled !== '1') throw new Error('Local Testing Mode requires LOCAL_TEST_MODE=1.');
  if (nodeEnv === 'production') throw new Error('Local Testing Mode cannot run in production.');
  if (stage !== 'local') throw new Error('Local Testing Mode is permitted only when STAGE=local.');
};

export class LocalTokenService {
  private readonly key: Uint8Array;
  private readonly revokedTokens = new Map<string, number>();

  constructor(key: Uint8Array = randomBytes(32), private readonly now = () => Date.now()) {
    if (key.byteLength < 32) throw new Error('Local token signing key must be at least 32 bytes.');
    this.key = key;
  }

  async issue(account: LocalTestAccount, ttlSeconds = LOCAL_TOKEN_TTL_SECONDS): Promise<string> {
    const issuedAt = Math.floor(this.now() / 1000);
    return new SignJWT({
      email: account.email,
      name: account.name,
      'cognito:groups': [],
      token_use: 'local',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(LOCAL_ISSUER)
      .setAudience(LOCAL_AUDIENCE)
      .setSubject(account.userId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + ttlSeconds)
      .setJti(randomUUID())
      .sign(this.key);
  }

  async verify(token: string): Promise<JWTPayload> {
    const { payload, protectedHeader } = await jwtVerify(token, this.key, {
      issuer: LOCAL_ISSUER,
      audience: LOCAL_AUDIENCE,
      currentDate: new Date(this.now()),
    });
    if (protectedHeader.alg !== 'HS256' || payload.token_use !== 'local' || typeof payload.sub !== 'string' || typeof payload.jti !== 'string') {
      throw new Error('Invalid local test token.');
    }
    const expiresAt = typeof payload.exp === 'number' ? payload.exp : 0;
    if ((this.revokedTokens.get(payload.jti) ?? 0) > Math.floor(this.now() / 1000)) throw new Error('Local test session has been signed out.');
    for (const [id, expires] of this.revokedTokens) if (expires <= Math.floor(this.now() / 1000)) this.revokedTokens.delete(id);
    if (expiresAt <= Math.floor(this.now() / 1000)) throw new Error('Local test token has expired.');
    return payload;
  }

  revoke(claims: JWTPayload): void {
    if (typeof claims.jti === 'string' && typeof claims.exp === 'number') this.revokedTokens.set(claims.jti, claims.exp);
  }
}

export const findLocalAccount = localTestAccount;
