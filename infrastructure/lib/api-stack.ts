import { fileURLToPath } from 'node:url';
import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import { CorsHttpMethod, HttpApi, HttpMethod, HttpNoneAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { UserPool, UserPoolClient, type IUserPool, type IUserPoolClient } from 'aws-cdk-lib/aws-cognito';
import type { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import type { Construct } from 'constructs';

const root = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

interface ApiStackProps extends StackProps {
  stage: string;
  origin: string;
  userPool?: IUserPool;
  userPoolClient?: IUserPoolClient;
  cognitoUserPoolId?: string;
  cognitoClientId?: string;
  mainTable: ITable;
  vaultTable: ITable;
}

export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const userPool = props.userPool ?? (props.cognitoUserPoolId
      ? UserPool.fromUserPoolId(this, 'ExistingUserPool', props.cognitoUserPoolId)
      : undefined);
    const userPoolClient = props.userPoolClient ?? (props.cognitoClientId
      ? UserPoolClient.fromUserPoolClientId(this, 'ExistingUserPoolClient', props.cognitoClientId)
      : undefined);
    if (!userPool || !userPoolClient) throw new Error('ApiStack requires a Cognito User Pool and App Client.');

    const jwtAuthorizer = new HttpJwtAuthorizer(
      'CognitoJwt',
      `https://cognito-idp.${Stack.of(this).region}.amazonaws.com/${userPool.userPoolId}`,
      { jwtAudience: [userPoolClient.userPoolClientId] },
    );
    const api = new HttpApi(this, 'Api', {
      apiName: `sss-${props.stage}-api`,
      defaultAuthorizer: jwtAuthorizer,
      defaultAuthorizationScopes: ['aws.cognito.signin.user.admin'],
      corsPreflight: {
        allowOrigins: [props.origin],
        allowHeaders: ['authorization', 'content-type'],
        allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST, CorsHttpMethod.PUT, CorsHttpMethod.PATCH, CorsHttpMethod.DELETE],
        maxAge: Duration.hours(1),
      },
    });

    const makeFunction = (name: string, entry: string, extraEnvironment: Record<string, string> = {}) => new NodejsFunction(this, name, {
      entry: root(entry),
      projectRoot: root(''),
      depsLockFilePath: root('package-lock.json'),
      runtime: Runtime.NODEJS_22_X,
      timeout: Duration.seconds(10),
      memorySize: 256,
      environment: {
        STAGE: props.stage,
        ALLOWED_ORIGIN: props.origin,
        MAIN_TABLE_NAME: props.mainTable.tableName,
        COGNITO_USER_POOL_ID: userPool.userPoolId,
        COGNITO_CLIENT_ID: userPoolClient.userPoolClientId,
        ...extraEnvironment,
      },
      bundling: { format: OutputFormat.ESM },
    });

    const health = makeFunction('Health', 'backend/src/modules/health/health.handler.ts');
    api.addRoutes({
      path: '/health',
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration('HealthRoute', health),
      authorizer: new HttpNoneAuthorizer(),
      authorizationScopes: [],
    });

    const me = makeFunction('CurrentUser', 'backend/src/modules/auth/me.handler.ts');
    me.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem'],
      resources: [props.mainTable.tableArn],
    }));
    api.addRoutes({
      path: '/me',
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration('CurrentUserRoute', me),
    });

    const profile = makeFunction('Profile', 'backend/src/modules/profiles/profile.handler.ts');
    profile.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
      resources: [props.mainTable.tableArn],
    }));
    api.addRoutes({
      path: '/me/profile',
      methods: [HttpMethod.GET, HttpMethod.PATCH, HttpMethod.PUT],
      integration: new HttpLambdaIntegration('ProfileRoute', profile),
    });

    const organizations = makeFunction('Organizations', 'backend/src/modules/organizations/organizations.handler.ts');
    organizations.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query'],
      resources: [props.mainTable.tableArn, `${props.mainTable.tableArn}/index/*`],
    }));
    api.addRoutes({
      path: '/orgs',
      methods: [HttpMethod.GET, HttpMethod.POST],
      integration: new HttpLambdaIntegration('OrganizationsRootRoute', organizations),
    });
    api.addRoutes({
      path: '/orgs/invitations/accept',
      methods: [HttpMethod.POST],
      integration: new HttpLambdaIntegration('AcceptOrgInvitationRoute', organizations),
    });
    api.addRoutes({
      path: '/orgs/{orgId}',
      methods: [HttpMethod.GET, HttpMethod.PATCH],
      integration: new HttpLambdaIntegration('OrganizationRoute', organizations),
    });
    api.addRoutes({
      path: '/orgs/{orgId}/members',
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration('OrganizationMembersRoute', organizations),
    });
    api.addRoutes({
      path: '/orgs/{orgId}/members/{userId}',
      methods: [HttpMethod.PATCH, HttpMethod.DELETE],
      integration: new HttpLambdaIntegration('OrganizationMemberRoute', organizations),
    });
    api.addRoutes({
      path: '/orgs/{orgId}/invitations',
      methods: [HttpMethod.GET, HttpMethod.POST],
      integration: new HttpLambdaIntegration('OrganizationInvitationsRoute', organizations),
    });
    api.addRoutes({
      path: '/orgs/{orgId}/invitations/{inviteId}',
      methods: [HttpMethod.DELETE],
      integration: new HttpLambdaIntegration('OrganizationInvitationRoute', organizations),
    });

    const event = makeFunction('GetEvent', 'backend/src/modules/events/get.handler.ts');
    event.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:Query'],
      resources: [props.mainTable.tableArn],
    }));
    api.addRoutes({
      path: '/orgs/{orgId}/events/{eventId}',
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration('GetEventRoute', event),
    });

    const manageEvents = makeFunction('ManageEvents', 'backend/src/modules/events/manage.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
    });
    manageEvents.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query'],
      resources: [`${props.mainTable.tableArn}`, `${props.mainTable.tableArn}/index/*`],
    }));
    manageEvents.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:Query'],
      resources: [props.vaultTable.tableArn],
    }));
    api.addRoutes({ path: '/orgs/{orgId}/events', methods: [HttpMethod.GET, HttpMethod.POST], integration: new HttpLambdaIntegration('ListCreateEventsRoute', manageEvents) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/manage', methods: [HttpMethod.GET, HttpMethod.PATCH, HttpMethod.DELETE], integration: new HttpLambdaIntegration('ManageEventRoute', manageEvents) });
    api.addRoutes({ path: '/events/join', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('JoinEventRoute', manageEvents) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/invite', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('CreateEventInviteRoute', manageEvents) });

    const participants = makeFunction('EventParticipants', 'backend/src/modules/events/participants.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
    });
    participants.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem'],
      resources: [props.mainTable.tableArn],
    }));
    participants.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:DeleteItem'],
      resources: [props.vaultTable.tableArn],
    }));
    participants.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:TransactWriteItems'],
      resources: [props.mainTable.tableArn, props.vaultTable.tableArn],
    }));
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/participants', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('ListEventParticipantsRoute', participants) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/participants/me', methods: [HttpMethod.GET, HttpMethod.PATCH], integration: new HttpLambdaIntegration('OwnEventParticipantRoute', participants) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/participants/{userId}', methods: [HttpMethod.DELETE], integration: new HttpLambdaIntegration('RemoveEventParticipantRoute', participants) });

    const questionnaire = makeFunction('EventQuestionnaire', 'backend/src/modules/events/questionnaire.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
    });
    questionnaire.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
      resources: [props.mainTable.tableArn],
    }));
    questionnaire.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem'],
      resources: [props.vaultTable.tableArn],
    }));
    questionnaire.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:TransactWriteItems'],
      resources: [props.mainTable.tableArn, props.vaultTable.tableArn],
    }));
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/questionnaire/{scope}', methods: [HttpMethod.GET, HttpMethod.PUT], integration: new HttpLambdaIntegration('EventQuestionnaireRoute', questionnaire) });

    new CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint });
  }
}
