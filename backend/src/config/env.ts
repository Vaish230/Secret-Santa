import { z } from 'zod';
import { assertLocalTestingConfiguration } from '../modules/auth/local-token';

const schema = z.object({
  STAGE: z.string().default('local'),
  PORT: z.coerce.number().int().positive().default(3001),
  ALLOWED_ORIGIN: z.string().url().default('http://localhost:5173'),
  MAIN_TABLE_NAME: z.string().min(1).optional(),
  VAULT_TABLE_NAME: z.string().min(1).optional(),
  CHAT_TABLE_NAME: z.string().min(1).optional(),
  GAME_TABLE_NAME: z.string().min(1).optional(),
  UPLOADS_BUCKET_NAME: z.string().min(1).optional(),
  BEDROCK_MODEL_ID: z.string().min(1).optional(),
  COGNITO_USER_POOL_ID: z.string().min(1).optional(),
  COGNITO_CLIENT_ID: z.string().min(1).optional(),
  AWS_REGION: z.string().min(1).optional(),
  LOCAL_TEST_MODE: z.enum(['0', '1']).default('0'),
  LOCAL_COGNITO_AUTH: z.enum(['0', '1']).default('0'),
  LOCAL_DATA_FILE: z.string().min(1).optional(),
});

export const loadEnv = () => {
  const env = schema.parse(process.env);
  if (env.LOCAL_COGNITO_AUTH === '1') {
    assertLocalTestingConfiguration(env.STAGE, env.LOCAL_TEST_MODE, process.env.NODE_ENV);
    if (!env.COGNITO_USER_POOL_ID || !env.COGNITO_CLIENT_ID) {
      throw new Error('LOCAL_COGNITO_AUTH requires Cognito pool and client IDs.');
    }
  }
  return env;
};
