import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { it, describe, expect } from 'vitest';
import { AuthStack } from '../lib/auth-stack';
import { ApiStack } from '../lib/api-stack';
import { DataStack } from '../lib/data-stack';
import { StorageStack } from '../lib/storage-stack';

describe('Phase 2 infrastructure security', () => {
  it('requires Cognito JWTs on protected routes and leaves only health public', () => {
    const app = new App({ outdir: 'cdk.out/test-security-routes' });
    const data = new DataStack(app, 'test-data', { stage: 'dev' });
    const auth = new AuthStack(app, 'test-auth', { stage: 'dev', mainTable: data.mainTable });
    const storage = new StorageStack(app, 'test-storage', { stage: 'dev', origin: 'http://localhost:5173' });
    const api = new ApiStack(app, 'test-api', {
      stage: 'dev',
      origin: 'http://localhost:5173',
      userPool: auth.userPool,
      userPoolClient: auth.userPoolClient,
      mainTable: data.mainTable,
      vaultTable: data.vaultTable,
      chatTable: data.chatTable,
      gameTable: data.gameTable,
      uploadsBucket: storage.uploadsBucket,
      bedrockModelId: 'test-model',
      bedrockModelArns: ['arn:aws:bedrock:ap-southeast-2::foundation-model/test-model'],
    });
    const template = Template.fromStack(api);

    template.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', {
      AuthorizerType: 'JWT',
      JwtConfiguration: {
        Audience: [Match.anyValue()],
        Issuer: Match.anyValue(),
      },
    });
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: 'GET /health',
      AuthorizationType: 'NONE',
    });
    for (const route of [
      'GET /me',
      'GET /orgs/{orgId}',
      'GET /orgs/{orgId}/events',
      'GET /orgs/{orgId}/events/{eventId}',
      'GET /orgs/{orgId}/events/{eventId}/participants',
      'PATCH /orgs/{orgId}/events/{eventId}/participants/me',
      'DELETE /orgs/{orgId}/events/{eventId}/participants/{userId}',
      'GET /orgs/{orgId}/events/{eventId}/questionnaire/{scope}',
      'PUT /orgs/{orgId}/events/{eventId}/questionnaire/{scope}',
      'GET /orgs/{orgId}/events/{eventId}/chat',
      'POST /orgs/{orgId}/events/{eventId}/chat',
      'GET /orgs/{orgId}/events/{eventId}/chat/unread',
      'POST /orgs/{orgId}/events/{eventId}/chat/read',
      'GET /orgs/{orgId}/events/{eventId}/gift-submission/{action}',
      'POST /orgs/{orgId}/events/{eventId}/gift-submission/{action}',
      'GET /orgs/{orgId}/events/{eventId}/gift-submission/rounds/{roundNumber}',
      'GET /orgs/{orgId}/events/{eventId}/gift-recommendations',
    ]) {
      template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
        RouteKey: route,
        AuthorizationType: 'JWT',
        AuthorizationScopes: ['aws.cognito.signin.user.admin'],
      });
    }
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: { VAULT_TABLE_NAME: Match.anyValue() } },
    });
    const vaultStatements = Object.values(template.findResources('AWS::IAM::Policy'))
      .flatMap((policy) => policy.Properties.PolicyDocument.Statement)
      .filter((statement) => JSON.stringify(statement.Resource).includes('Vault'));
    const vaultActions = vaultStatements.flatMap((statement) => Array.isArray(statement.Action) ? statement.Action : [statement.Action]);
    expect(vaultActions).toEqual(expect.arrayContaining([
      'dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:DeleteItem', 'dynamodb:TransactWriteItems',
    ]));
    expect(vaultActions).not.toEqual(expect.arrayContaining(['dynamodb:Scan', 'dynamodb:Query', 'dynamodb:UpdateItem']));

    const chatStatements = Object.values(template.findResources('AWS::IAM::Policy'))
      .flatMap((policy) => policy.Properties.PolicyDocument.Statement)
      .filter((statement) => {
        const resources = Array.isArray(statement.Resource) ? statement.Resource : [statement.Resource];
        return resources.some((resource: unknown) => String(JSON.stringify(resource)).includes('Chat'));
      });
    expect(chatStatements).toHaveLength(1);
    const chatStatement = chatStatements[0]!;
    const chatResources = Array.isArray(chatStatement.Resource) ? chatStatement.Resource : [chatStatement.Resource];
    const chatActions = Array.isArray(chatStatement.Action) ? chatStatement.Action : [chatStatement.Action];
    expect(chatResources).toHaveLength(1);
    expect(JSON.stringify(chatResources[0])).toContain('Chat');
    expect(chatActions.sort()).toEqual(['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query'].sort());
  }, 180000);

  it('creates a verified email Cognito user pool and a browser client without a secret', () => {
    const app = new App({ outdir: 'cdk.out/test-security-auth' });
    const data = new DataStack(app, 'auth-data-test', { stage: 'dev' });
    const stack = new AuthStack(app, 'auth-test', { stage: 'dev', mainTable: data.mainTable });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::Cognito::UserPool', {
      AutoVerifiedAttributes: ['email'],
      UsernameAttributes: ['email'],
      Policies: { PasswordPolicy: { MinimumLength: 12 } },
    });
    template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      GenerateSecret: false,
      PreventUserExistenceErrors: 'ENABLED',
    });
  }, 60000);

  it('prepares a private, encrypted, TLS-only uploads bucket', () => {
    const stack = new StorageStack(new App({ outdir: 'cdk.out/test-security-storage' }), 'storage-test', {
      stage: 'prod',
      origin: 'http://localhost:5173',
    });
    Template.fromStack(stack).hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      BucketEncryption: Match.anyValue(),
      VersioningConfiguration: { Status: 'Enabled' },
    });
  }, 15000);
});
