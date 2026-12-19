/** Cognito email-alias pools require a non-email username at registration. */
export const createCognitoSignUpUsername = (): string => `sss-${crypto.randomUUID()}`;
