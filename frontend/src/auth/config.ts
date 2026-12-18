import { Amplify } from 'aws-amplify';

const loopbackHost = typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
export const localTestMode = import.meta.env.DEV && import.meta.env.VITE_LOCAL_TEST_MODE === '1' && loopbackHost;

const cleanEnv = (value: string | undefined) => value?.trim() || undefined;

const userPoolId = cleanEnv(import.meta.env.VITE_COGNITO_USER_POOL_ID);
const userPoolClientId = cleanEnv(import.meta.env.VITE_COGNITO_CLIENT_ID);

const poolIdPattern = /^[\w-]+_[0-9A-Za-z]+$/;
const clientIdPattern = /^[\w+]+$/;

const configurationErrors: string[] = [];
if (!userPoolId) configurationErrors.push('VITE_COGNITO_USER_POOL_ID is missing.');
else if (userPoolId.length > 55) {
  configurationErrors.push('VITE_COGNITO_USER_POOL_ID must be 55 characters or fewer.');
} else if (!poolIdPattern.test(userPoolId)) {
  configurationErrors.push('VITE_COGNITO_USER_POOL_ID is not a valid Cognito User Pool ID.');
}
if (!userPoolClientId) configurationErrors.push('VITE_COGNITO_CLIENT_ID is missing.');
else if (userPoolClientId.length > 128) {
  configurationErrors.push('VITE_COGNITO_CLIENT_ID must be 128 characters or fewer.');
} else if (!clientIdPattern.test(userPoolClientId)) {
  configurationErrors.push('VITE_COGNITO_CLIENT_ID is not a valid Cognito App Client ID.');
}

export const authConfigError = configurationErrors.length
  ? `Authentication is not configured: ${configurationErrors.join(' ')}`
  : undefined;

export const authConfigured = !authConfigError;

// This module is imported by the application entry point before any Auth API call.
// Keep the single configure call here so all Auth APIs share Amplify's global context.
let configured = false;
if (!localTestMode && authConfigured && userPoolId && userPoolClientId && !configured) {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId,
        userPoolClientId,
        loginWith: { email: true },
      },
    },
  });
  configured = true;
}

export const requireAuthConfiguration = () => {
  if (authConfigError) throw new Error(authConfigError);
};
