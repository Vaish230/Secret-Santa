import { fileURLToPath } from 'node:url';
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import {
  AccountRecovery,
  ClientAttributes,
  UserPool,
  UserPoolClientIdentityProvider,
  UserPoolOperation,
  UserPoolGroup,
  VerificationEmailStyle,
} from 'aws-cdk-lib/aws-cognito';
import type { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import type { Construct } from 'constructs';

export class AuthStack extends Stack {
  readonly userPool: UserPool;
  readonly userPoolClient: ReturnType<UserPool['addClient']>;

  constructor(scope: Construct, id: string, props: StackProps & { stage: string; mainTable: ITable }) {
    super(scope, id, props);
    const production = props.stage === 'prod';

    this.userPool = new UserPool(this, 'Users', {
      userPoolName: `sss-${props.stage}-users`,
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      standardAttributes: {
        email: { required: true, mutable: true },
        fullname: { required: false, mutable: true },
      },
      autoVerify: { email: true },
      userVerification: {
        emailSubject: 'Your Secret Santa verification code',
        emailBody: 'Your verification code is {####}',
        emailStyle: VerificationEmailStyle.CODE,
      },
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
      accountRecovery: AccountRecovery.EMAIL_ONLY,
      deletionProtection: production,
      removalPolicy: production ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });

    const profileOnConfirmation = new NodejsFunction(this, 'ProfileOnConfirmation', {
      entry: fileURLToPath(new URL('../../backend/src/modules/auth/post-confirmation.handler.ts', import.meta.url)),
      projectRoot: fileURLToPath(new URL('../../', import.meta.url)),
      depsLockFilePath: fileURLToPath(new URL('../../package-lock.json', import.meta.url)),
      runtime: Runtime.NODEJS_22_X,
      timeout: Duration.seconds(10),
      memorySize: 256,
      environment: { MAIN_TABLE_NAME: props.mainTable.tableName, STAGE: props.stage },
      bundling: { format: OutputFormat.ESM },
    });
    profileOnConfirmation.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:UpdateItem'],
      resources: [props.mainTable.tableArn],
    }));
    this.userPool.addTrigger(UserPoolOperation.POST_CONFIRMATION, profileOnConfirmation);

    // Platform-wide privilege is managed by Cognito. Organisation and event roles
    // are tenant-scoped records in Main and are never inferred from a global group.
    new UserPoolGroup(this, 'PlatformAdministrators', {
      userPool: this.userPool,
      groupName: 'PlatformAdministrator',
      description: 'Platform-wide administrators; tightly controlled by operators.',
    });

    this.userPoolClient = this.userPool.addClient('WebClient', {
      userPoolClientName: `sss-${props.stage}-web`,
      generateSecret: false,
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      authFlows: { userSrp: true },
      supportedIdentityProviders: [UserPoolClientIdentityProvider.COGNITO],
      readAttributes: new ClientAttributes().withStandardAttributes({ email: true, fullname: true }),
      writeAttributes: new ClientAttributes().withStandardAttributes({ email: true, fullname: true }),
    });

    new CfnOutput(this, 'UserPoolId', { value: this.userPool.userPoolId });
    new CfnOutput(this, 'UserPoolClientId', { value: this.userPoolClient.userPoolClientId });
    new CfnOutput(this, 'CognitoRegion', { value: Stack.of(this).region });
    new CfnOutput(this, 'CognitoIssuer', {
      value: `https://cognito-idp.${Stack.of(this).region}.amazonaws.com/${this.userPool.userPoolId}`,
    });
  }
}
