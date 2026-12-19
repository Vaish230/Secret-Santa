import { describe, expect, it } from 'vitest';
import { createCognitoSignUpUsername } from './cognito-username';

describe('Cognito sign-up usernames', () => {
  it('generates unique non-email usernames for email-alias pools', () => {
    const first = createCognitoSignUpUsername();
    const second = createCognitoSignUpUsername();

    expect(first).toMatch(/^sss-[0-9a-f-]{36}$/i);
    expect(first).not.toContain('@');
    expect(second).not.toBe(first);
  });
});
