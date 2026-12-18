import { describe, expect, it } from 'vitest';
import { LOCAL_TEST_ACCOUNTS } from '../src/modules/auth/local-accounts';
import { assertLocalTestingConfiguration, LocalTokenService } from '../src/modules/auth/local-token';

describe('local test authentication', () => {
  it('issues signed identities only for the three predefined accounts and supports account switching', async () => {
    const service = new LocalTokenService(new Uint8Array(32).fill(4));
    const first = await service.issue(LOCAL_TEST_ACCOUNTS[0]!);
    const second = await service.issue(LOCAL_TEST_ACCOUNTS[1]!);
    expect((await service.verify(first)).sub).toBe('local-organizer');
    expect((await service.verify(second)).sub).toBe('local-participant-1');
    expect(LOCAL_TEST_ACCOUNTS.map((account) => account.email)).toEqual([
      'organizer@test.local', 'participant1@test.local', 'participant2@test.local',
    ]);
  });

  it('rejects invalid and expired local tokens and revokes signed-out sessions', async () => {
    let now = 1_900_000_000_000;
    const service = new LocalTokenService(new Uint8Array(32).fill(7), () => now);
    await expect(service.verify('not.a.token')).rejects.toThrow();
    const expired = await service.issue(LOCAL_TEST_ACCOUNTS[0]!, -1);
    await expect(service.verify(expired)).rejects.toThrow();

    now += 1000;
    const token = await service.issue(LOCAL_TEST_ACCOUNTS[0]!);
    const claims = await service.verify(token);
    service.revoke(claims);
    await expect(service.verify(token)).rejects.toThrow(/signed out/i);
  });

  it('requires the explicit local stage and rejects production configuration', () => {
    expect(() => assertLocalTestingConfiguration('local', '1', 'test')).not.toThrow();
    expect(() => assertLocalTestingConfiguration('staging', '1', 'test')).toThrow(/STAGE=local/);
    expect(() => assertLocalTestingConfiguration('prod', '1', 'production')).toThrow(/cannot run in production/);
    expect(() => assertLocalTestingConfiguration('local', '0', 'test')).toThrow(/LOCAL_TEST_MODE=1/);
  });
});
