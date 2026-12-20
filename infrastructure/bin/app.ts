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

const origin = app.node.tryGetContext('origin') ?? (stage === 'dev'
  ? 'http://localhost:5173,http://localhost:5174,https://secret-santa-7zrsm1.amplify.app'
  : 'http://localhost:5173');
const origins = String(origin).split(',').map((value) => value.trim()).filter(Boolean);
const cognitoUserPoolId = app.node.tryGetContext('cognitoUserPoolId') ?? process.env.COGNITO_USER_POOL_ID;
const cognitoClientId = app.node.tryGetContext('cognitoClientId') ?? process.env.COGNITO_CLIENT_ID;
const requestedBedrockModelId = app.node.tryGetContext('bedrockModelId') ?? process.env.BEDROCK_MODEL_ID;
const bedrockModelId = requestedBedrockModelId ?? 'amazon.nova-lite-v1:0';
const configuredBedrockModelArns = app.node.tryGetContext('bedrockModelArns') ?? process.env.BEDROCK_MODEL_ARNS;
const bedrockRegion = process.env.CDK_DEFAULT_REGION ?? 'ap-southeast-2';
const bedrockModelArnsValue = configuredBedrockModelArns ?? (requestedBedrockModelId
  ? (requestedBedrockModelId.startsWith('arn:') || requestedBedrockModelId.split('.').length >= 3
    ? ''
    : `arn:aws:bedrock:${bedrockRegion}::foundation-model/${requestedBedrockModelId}`)
  : `arn:aws:bedrock:${bedrockRegion}::foundation-model/${bedrockModelId}`);
const bedrockModelArns = String(bedrockModelArnsValue).split(',').map((value) => value.trim()).filter(Boolean);
if (!bedrockModelArns.length) {
  throw new Error('Provide bedrockModelArns for custom Bedrock inference profile IDs or ARNs.');
}
if (Boolean(cognitoUserPoolId) !== Boolean(cognitoClientId)) {
  throw new Error('Provide both cognitoUserPoolId and cognitoClientId to import an existing Cognito setup.');
}
const env = {
  ...(process.env.CDK_DEFAULT_ACCOUNT ? { account: process.env.CDK_DEFAULT_ACCOUNT } : {}),
  ...(process.env.CDK_DEFAULT_REGION ? { region: process.env.CDK_DEFAULT_REGION } : {}),
};

const data = new DataStack(app, `sss-${stage}-data`, { stage, env });
const auth = cognitoUserPoolId && cognitoClientId
  ? undefined
  : new AuthStack(app, `sss-${stage}-auth`, { stage, env, mainTable: data.mainTable });
const storage = new StorageStack(app, `sss-${stage}-storage`, { stage, origin, origins, env });
new ApiStack(app, `sss-${stage}-api`, {
  stage,
  origin,
  origins,
  env,
  ...(auth ? { userPool: auth.userPool, userPoolClient: auth.userPoolClient } : {}),
  ...(cognitoUserPoolId && cognitoClientId ? { cognitoUserPoolId, cognitoClientId } : {}),
  mainTable: data.mainTable,
  vaultTable: data.vaultTable,
  chatTable: data.chatTable,
  gameTable: data.gameTable,
  uploadsBucket: storage.uploadsBucket,
  bedrockModelId,
  ...(bedrockModelArns.length ? { bedrockModelArns } : {}),
});
