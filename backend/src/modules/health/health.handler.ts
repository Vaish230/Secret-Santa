import type { Health } from '@sss/shared';
import { loadEnv } from '../../config/env';
import { handle } from '../../shared/http';

export const handler = handle<Health>(async () => ({ status: 'ok', stage: loadEnv().STAGE }));
