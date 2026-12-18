import { App } from 'aws-cdk-lib';
import { ApiStack } from '../lib/api-stack';
import { AuthStack } from '../lib/auth-stack';
import { DataStack } from '../lib/data-stack';
import { StorageStack } from '../lib/storage-stack';

const app = new App();
const stage = app.node.tryGetContext('stage') ?? 'dev';
if (!['dev', 'staging', 'prod'].includes(stage)) {
  throw new Error(`Unknown stage "${stage}". Use dev, staging, or prod.`);
}

const origin = app.node.tryGetContext('origin') ?? 'http://localhost:5173';
const env = {
  ...(process.env.CDK_DEFAULT_ACCOUNT ? { account: process.env.CDK_DEFAULT_ACCOUNT } : {}),
  ...(process.env.CDK_DEFAULT_REGION ? { region: process.env.CDK_DEFAULT_REGION } : {}),
};

const data = new DataStack(app, `sss-${stage}-data`, { stage, env });
const auth = new AuthStack(app, `sss-${stage}-auth`, { stage, env, mainTable: data.mainTable });
new StorageStack(app, `sss-${stage}-storage`, { stage, origin, env });
new ApiStack(app, `sss-${stage}-api`, {
  stage,
  origin,
  env,
  userPool: auth.userPool,
  userPoolClient: auth.userPoolClient,
  mainTable: data.mainTable,
  vaultTable: data.vaultTable,
});
