import { fileURLToPath } from 'node:url';
import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import { CorsHttpMethod, HttpApi, HttpMethod, HttpNoneAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { UserPool, UserPoolClient, type IUserPool, type IUserPoolClient } from 'aws-cdk-lib/aws-cognito';
import type { ITable } from 'aws-cdk-lib/aws-dynamodb';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import type { Construct } from 'constructs';

const root = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

interface ApiStackProps extends StackProps {
  stage: string;
  origin: string;
  origins?: string[];
  userPool?: IUserPool;
  userPoolClient?: IUserPoolClient;
  cognitoUserPoolId?: string;
  cognitoClientId?: string;
  gameTable: ITable;
  uploadsBucket: IBucket;
  bedrockModelId?: string;
  bedrockModelArns?: string[];
  mainTable: ITable;
  vaultTable: ITable;
  chatTable: ITable;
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
        allowOrigins: props.origins ?? [props.origin],
        allowHeaders: ['authorization', 'content-type'],
        allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST, CorsHttpMethod.PUT, CorsHttpMethod.PATCH, CorsHttpMethod.DELETE],
        maxAge: Duration.hours(1),
      },
    });

    const makeFunction = (name: string, entry: string, extraEnvironment: Record<string, string> = {}, timeoutSeconds = 10) => new NodejsFunction(this, name, {
      entry: root(entry),
      projectRoot: root(''),
      depsLockFilePath: root('package-lock.json'),
      runtime: Runtime.NODEJS_22_X,
      timeout: Duration.seconds(timeoutSeconds),
      memorySize: 256,
      environment: {
        STAGE: props.stage,
        ALLOWED_ORIGIN: (props.origins ?? [props.origin])[0] ?? props.origin,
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
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query', 'dynamodb:TransactWriteItems'],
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
      actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:PutItem', 'dynamodb:TransactWriteItems'],
      resources: [props.mainTable.tableArn],
    }));
    api.addRoutes({
      path: '/orgs/{orgId}/events/{eventId}',
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration('GetEventRoute', event),
    });
    api.addRoutes({ path: '/events/{eventId}', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('GetStandaloneEventRoute', event) });

    const manageEvents = makeFunction('ManageEvents', 'backend/src/modules/events/manage.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
    });
    manageEvents.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query', 'dynamodb:TransactWriteItems'],
      resources: [`${props.mainTable.tableArn}`, `${props.mainTable.tableArn}/index/*`],
    }));
    manageEvents.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:Query'],
      resources: [props.vaultTable.tableArn],
    }));
    api.addRoutes({ path: '/orgs/{orgId}/events', methods: [HttpMethod.GET, HttpMethod.POST], integration: new HttpLambdaIntegration('ListCreateEventsRoute', manageEvents) });
    api.addRoutes({ path: '/events', methods: [HttpMethod.GET, HttpMethod.POST], integration: new HttpLambdaIntegration('ListCreateStandaloneEventsRoute', manageEvents) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/manage', methods: [HttpMethod.GET, HttpMethod.PATCH, HttpMethod.DELETE], integration: new HttpLambdaIntegration('ManageEventRoute', manageEvents) });
    api.addRoutes({ path: '/events/{eventId}/manage', methods: [HttpMethod.GET, HttpMethod.PATCH, HttpMethod.DELETE], integration: new HttpLambdaIntegration('ManageStandaloneEventRoute', manageEvents) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/reveal/{action}', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('ManageEventRevealRoute', manageEvents) });
    api.addRoutes({ path: '/events/{eventId}/reveal/{action}', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('ManageStandaloneEventRevealRoute', manageEvents) });
    api.addRoutes({ path: '/events/join', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('JoinEventRoute', manageEvents) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/invite', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('CreateEventInviteRoute', manageEvents) });
    api.addRoutes({ path: '/events/{eventId}/invite', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('CreateStandaloneEventInviteRoute', manageEvents) });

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
    api.addRoutes({ path: '/events/{eventId}/participants', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('ListStandaloneEventParticipantsRoute', participants) });
    api.addRoutes({ path: '/events/{eventId}/participants/me', methods: [HttpMethod.GET, HttpMethod.PATCH], integration: new HttpLambdaIntegration('OwnStandaloneEventParticipantRoute', participants) });
    api.addRoutes({ path: '/events/{eventId}/participants/{userId}', methods: [HttpMethod.DELETE], integration: new HttpLambdaIntegration('RemoveStandaloneEventParticipantRoute', participants) });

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
    api.addRoutes({ path: '/events/{eventId}/questionnaire/{scope}', methods: [HttpMethod.GET, HttpMethod.PUT], integration: new HttpLambdaIntegration('StandaloneEventQuestionnaireRoute', questionnaire) });

    const friendshipQuestionnaire = makeFunction('EventFriendshipQuestionnaire', 'backend/src/modules/events/friendship-questionnaire.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
    });
    friendshipQuestionnaire.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:TransactWriteItems'],
      resources: [props.mainTable.tableArn],
    }));
    friendshipQuestionnaire.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem', 'dynamodb:TransactWriteItems'],
      resources: [props.vaultTable.tableArn],
    }));
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/friendship-questionnaire', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('EventFriendshipQuestionnaireRoute', friendshipQuestionnaire) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/friendship-questionnaire/responses', methods: [HttpMethod.PUT], integration: new HttpLambdaIntegration('SaveEventFriendshipResponseRoute', friendshipQuestionnaire) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/friendship-questionnaire/consent', methods: [HttpMethod.PUT], integration: new HttpLambdaIntegration('SaveEventFriendshipConsentRoute', friendshipQuestionnaire) });
    api.addRoutes({ path: '/events/{eventId}/friendship-questionnaire', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('StandaloneEventFriendshipQuestionnaireRoute', friendshipQuestionnaire) });
    api.addRoutes({ path: '/events/{eventId}/friendship-questionnaire/responses', methods: [HttpMethod.PUT], integration: new HttpLambdaIntegration('SaveStandaloneEventFriendshipResponseRoute', friendshipQuestionnaire) });
    api.addRoutes({ path: '/events/{eventId}/friendship-questionnaire/consent', methods: [HttpMethod.PUT], integration: new HttpLambdaIntegration('SaveStandaloneEventFriendshipConsentRoute', friendshipQuestionnaire) });

    const matching = makeFunction('EventMatching', 'backend/src/modules/events/matching.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
    });
    matching.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query', 'dynamodb:TransactWriteItems'],
      resources: [props.mainTable.tableArn],
    }));
    matching.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem'],
      resources: [props.vaultTable.tableArn],
    }));
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/restrictions', methods: [HttpMethod.GET, HttpMethod.POST], integration: new HttpLambdaIntegration('EventRestrictionsRoute', matching) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/restrictions/{giverUserId}/{excludedUserId}', methods: [HttpMethod.DELETE], integration: new HttpLambdaIntegration('EventRestrictionItemRoute', matching) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/matching', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('EventMatchingStatusRoute', matching) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/matching/generate', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('EventMatchingGenerateRoute', matching) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/matching/host-inclusion-rematch', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('EventHostInclusionRematchRoute', matching) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/assignment/me', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('EventAssignmentMeRoute', matching) });
    api.addRoutes({ path: '/events/{eventId}/restrictions', methods: [HttpMethod.GET, HttpMethod.POST], integration: new HttpLambdaIntegration('StandaloneEventRestrictionsRoute', matching) });
    api.addRoutes({ path: '/events/{eventId}/restrictions/{giverUserId}/{excludedUserId}', methods: [HttpMethod.DELETE], integration: new HttpLambdaIntegration('StandaloneEventRestrictionItemRoute', matching) });
    api.addRoutes({ path: '/events/{eventId}/matching', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('StandaloneEventMatchingStatusRoute', matching) });
    api.addRoutes({ path: '/events/{eventId}/matching/generate', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('StandaloneEventMatchingGenerateRoute', matching) });
    api.addRoutes({ path: '/events/{eventId}/matching/host-inclusion-rematch', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('StandaloneEventHostRematchRoute', matching) });
    api.addRoutes({ path: '/events/{eventId}/assignment/me', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('StandaloneEventAssignmentMeRoute', matching) });

    const revealParty = makeFunction('RevealParty', 'backend/src/modules/events/reveal-party.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
    });
    revealParty.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:Query', 'dynamodb:TransactWriteItems'],
      resources: [props.mainTable.tableArn],
    }));
    revealParty.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query'],
      resources: [props.vaultTable.tableArn],
    }));
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/reveal-party', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('EventRevealPartyRoomRoute', revealParty) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/reveal-party/start', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('StartEventRevealPartyRoute', revealParty) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/reveal-party/guess', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('SubmitEventRevealPartyGuessRoute', revealParty) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/reveal-party/rounds/{action}', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('EventRevealPartyRoundActionRoute', revealParty) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/reveal-party/complete', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('CompleteEventRevealPartyRoute', revealParty) });
    api.addRoutes({ path: '/events/{eventId}/reveal-party', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('StandaloneEventRevealPartyRoomRoute', revealParty) });
    api.addRoutes({ path: '/events/{eventId}/reveal-party/start', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('StartStandaloneEventRevealPartyRoute', revealParty) });
    api.addRoutes({ path: '/events/{eventId}/reveal-party/guess', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('SubmitStandaloneEventRevealPartyGuessRoute', revealParty) });
    api.addRoutes({ path: '/events/{eventId}/reveal-party/rounds/{action}', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('StandaloneEventRevealPartyRoundActionRoute', revealParty) });
    api.addRoutes({ path: '/events/{eventId}/reveal-party/complete', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('CompleteStandaloneEventRevealPartyRoute', revealParty) });

    const chat = makeFunction('EventAnonymousChat', 'backend/src/modules/events/chat.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
      CHAT_TABLE_NAME: props.chatTable.tableName,
    });
    chat.addToRolePolicy(new PolicyStatement({ actions: ['dynamodb:GetItem', 'dynamodb:Query'], resources: [props.mainTable.tableArn, props.vaultTable.tableArn] }));
    chat.addToRolePolicy(new PolicyStatement({ actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem'], resources: [props.chatTable.tableArn] }));
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/chat', methods: [HttpMethod.GET, HttpMethod.POST], integration: new HttpLambdaIntegration('EventAnonymousChatRoute', chat) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/chat/unread', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('EventAnonymousChatUnreadRoute', chat) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/chat/read', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('EventAnonymousChatReadRoute', chat) });
    api.addRoutes({ path: '/events/{eventId}/chat', methods: [HttpMethod.GET, HttpMethod.POST], integration: new HttpLambdaIntegration('StandaloneEventAnonymousChatRoute', chat) });
    api.addRoutes({ path: '/events/{eventId}/chat/unread', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('StandaloneEventAnonymousChatUnreadRoute', chat) });
    api.addRoutes({ path: '/events/{eventId}/chat/read', methods: [HttpMethod.POST], integration: new HttpLambdaIntegration('StandaloneEventAnonymousChatReadRoute', chat) });

    const giftSubmission = makeFunction('EventGiftSubmission', 'backend/src/modules/events/gift-submission.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
      GAME_TABLE_NAME: props.gameTable.tableName,
      UPLOADS_BUCKET_NAME: props.uploadsBucket.bucketName,
    });
    giftSubmission.addToRolePolicy(new PolicyStatement({ actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem'], resources: [props.mainTable.tableArn, props.vaultTable.tableArn, props.gameTable.tableArn] }));
    giftSubmission.addToRolePolicy(new PolicyStatement({ actions: ['dynamodb:Query'], resources: [`${props.gameTable.tableArn}/index/GSI1`] }));
    props.uploadsBucket.grantPut(giftSubmission, 'events/*');
    props.uploadsBucket.grantRead(giftSubmission, 'events/*');
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/gift-submission/{action}', methods: [HttpMethod.GET, HttpMethod.POST], integration: new HttpLambdaIntegration('EventGiftSubmissionRoute', giftSubmission) });
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/gift-submission/rounds/{roundNumber}', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('EventGiftRoundImageRoute', giftSubmission) });
    api.addRoutes({ path: '/events/{eventId}/gift-submission/{action}', methods: [HttpMethod.GET, HttpMethod.POST], integration: new HttpLambdaIntegration('StandaloneEventGiftSubmissionRoute', giftSubmission) });
    api.addRoutes({ path: '/events/{eventId}/gift-submission/rounds/{roundNumber}', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('StandaloneEventGiftRoundImageRoute', giftSubmission) });

    const recommendations = makeFunction('GiftRecommendations', 'backend/src/modules/events/gift-recommendations.handler.ts', {
      VAULT_TABLE_NAME: props.vaultTable.tableName,
      BEDROCK_MODEL_ID: props.bedrockModelId ?? '',
    }, 30);
    recommendations.addToRolePolicy(new PolicyStatement({ actions: ['dynamodb:GetItem', 'dynamodb:Query'], resources: [props.mainTable.tableArn, props.vaultTable.tableArn] }));
    recommendations.addToRolePolicy(new PolicyStatement({ actions: ['dynamodb:GetItem'], resources: [`${props.mainTable.tableArn}/index/GSI2`] }));
    if (props.bedrockModelArns?.length) {
      recommendations.addToRolePolicy(new PolicyStatement({ actions: ['bedrock:InvokeModel'], resources: props.bedrockModelArns }));
    }
    api.addRoutes({ path: '/orgs/{orgId}/events/{eventId}/gift-recommendations', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('EventGiftRecommendationsRoute', recommendations) });
    api.addRoutes({ path: '/events/{eventId}/gift-recommendations', methods: [HttpMethod.GET], integration: new HttpLambdaIntegration('StandaloneEventGiftRecommendationsRoute', recommendations) });

    new CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint });
  }
}
