import { z } from 'zod';

const schema = z.object({
  STAGE: z.string().default('local'),
  PORT: z.coerce.number().int().positive().default(3001),
  ALLOWED_ORIGIN: z.string().url().default('http://localhost:5173'),
  MAIN_TABLE_NAME: z.string().min(1).optional(),
  VAULT_TABLE_NAME: z.string().min(1).optional(),
  COGNITO_USER_POOL_ID: z.string().min(1).optional(),
  COGNITO_CLIENT_ID: z.string().min(1).optional(),
  AWS_REGION: z.string().min(1).optional(),
  LOCAL_TEST_MODE: z.enum(['0', '1']).default('0'),
});

export const loadEnv = () => schema.parse(process.env);
