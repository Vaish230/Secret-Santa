import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { verifyCognitoAccessToken } from '../src/modules/auth/jwt';

const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_testpool';
const config = { issuer, clientId: 'web-client' };

describe('Cognito access token validation', () => {
  it('accepts a signed, unexpired access token for the configured pool and client', async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const publicJwk = { ...await exportJWK(publicKey), kid: 'test-key', alg: 'RS256', use: 'sig' };
    const keySet = createLocalJWKSet({ keys: [publicJwk] });
    const token = await new SignJWT({ token_use: 'access', client_id: config.clientId, scope: 'aws.cognito.signin.user.admin' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(issuer)
      .setSubject('user-123')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

    await expect(verifyCognitoAccessToken(token, keySet, config)).resolves.toMatchObject({ sub: 'user-123' });
  });

  it('rejects expired tokens before claims are trusted', async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const publicJwk = { ...await exportJWK(publicKey), kid: 'expired-key', alg: 'RS256', use: 'sig' };
    const keySet = createLocalJWKSet({ keys: [publicJwk] });
    const token = await new SignJWT({ token_use: 'access', client_id: config.clientId, scope: 'aws.cognito.signin.user.admin' })
      .setProtectedHeader({ alg: 'RS256', kid: 'expired-key' })
      .setIssuer(issuer)
      .setSubject('user-123')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 60)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
      .sign(privateKey);

    await expect(verifyCognitoAccessToken(token, keySet, config)).rejects.toThrow();
  });

  it('rejects a token minted for another client or token purpose', async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const publicJwk = { ...await exportJWK(publicKey), kid: 'wrong-client-key', alg: 'RS256', use: 'sig' };
    const keySet = createLocalJWKSet({ keys: [publicJwk] });
    const token = await new SignJWT({ token_use: 'id', client_id: 'other-client', scope: 'openid' })
      .setProtectedHeader({ alg: 'RS256', kid: 'wrong-client-key' })
      .setIssuer(issuer)
      .setSubject('user-123')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

    await expect(verifyCognitoAccessToken(token, keySet, config)).rejects.toThrow('Invalid Cognito access token.');
  });

  it('rejects a valid access token without the API access scope', async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const publicJwk = { ...await exportJWK(publicKey), kid: 'missing-scope-key', alg: 'RS256', use: 'sig' };
    const keySet = createLocalJWKSet({ keys: [publicJwk] });
    const token = await new SignJWT({ token_use: 'access', client_id: config.clientId, scope: 'openid' })
      .setProtectedHeader({ alg: 'RS256', kid: 'missing-scope-key' })
      .setIssuer(issuer)
      .setSubject('user-123')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

    await expect(verifyCognitoAccessToken(token, keySet, config)).rejects.toThrow('Invalid Cognito access token.');
  });
});
