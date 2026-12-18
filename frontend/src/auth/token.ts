import { localTestMode, requireAuthConfiguration } from './config';
import { localSessionToken } from './local-session';

export const getCurrentAccessToken = async (): Promise<string | undefined> => {
  if (localTestMode) return localSessionToken();
  requireAuthConfiguration();
  const { fetchAuthSession } = await import('aws-amplify/auth');
  const session = await fetchAuthSession();
  return session.tokens?.accessToken?.toString();
};
