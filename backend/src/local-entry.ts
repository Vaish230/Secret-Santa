import { assertLocalTestingConfiguration } from './modules/auth/local-token';
import { LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE } from './shared/local-document-store';

try {
  process.loadEnvFile();
} catch {
  // Environment variables may be supplied by the shell instead of an .env file.
}

if (process.env.LOCAL_TEST_MODE === '1') {
  assertLocalTestingConfiguration(process.env.STAGE, process.env.LOCAL_TEST_MODE, process.env.NODE_ENV);
  process.env.MAIN_TABLE_NAME = LOCAL_MAIN_TABLE;
  process.env.VAULT_TABLE_NAME = LOCAL_VAULT_TABLE;
}

const { startLocalServer } = await import('./local');
startLocalServer();
