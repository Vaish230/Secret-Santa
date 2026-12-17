import { z } from 'zod';

const schema = z.object({
  STAGE: z.string().default('local'),
  PORT: z.coerce.number().int().positive().default(3001),
  ALLOWED_ORIGIN: z.string().url().default('http://localhost:5173'),
});

export const loadEnv = () => schema.parse(process.env);
