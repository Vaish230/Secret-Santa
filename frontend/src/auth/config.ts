import { Amplify } from 'aws-amplify';

export const cognitoConfig = {
  userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined,
  userPoolClientId: import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined,
};

export const authConfigured = Boolean(cognitoConfig.userPoolId && cognitoConfig.userPoolClientId);

const { userPoolId, userPoolClientId } = cognitoConfig;
if (userPoolId && userPoolClientId) {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId,
        userPoolClientId,
        loginWith: { email: true },
      },
    },
  });
}
