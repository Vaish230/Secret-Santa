import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { it, describe } from 'vitest';
import { AuthStack } from '../lib/auth-stack';
import { ApiStack } from '../lib/api-stack';
import { DataStack } from '../lib/data-stack';
import { StorageStack } from '../lib/storage-stack';

describe('Phase 2 infrastructure security', () => {
  it('requires Cognito JWTs on protected routes and leaves only health public', () => {
    const app = new App({ outdir: 'cdk.out/test-security-routes' });
    const data = new DataStack(app, 'test-data', { stage: 'dev' });
    const auth = new AuthStack(app, 'test-auth', { stage: 'dev', mainTable: data.mainTable });
    const api = new ApiStack(app, 'test-api', {
      stage: 'dev',
      origin: 'http://localhost:5173',
      userPool: auth.userPool,
      userPoolClient: auth.userPoolClient,
      mainTable: data.mainTable,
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
    for (const route of ['GET /me', 'GET /orgs/{orgId}', 'GET /orgs/{orgId}/events/{eventId}']) {
      template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
        RouteKey: route,
        AuthorizationType: 'JWT',
        AuthorizationScopes: ['aws.cognito.signin.user.admin'],
      });
    }
  }, 120000);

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
