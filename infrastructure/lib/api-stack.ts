import { fileURLToPath } from 'node:url';
import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import { HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import type { Construct } from 'constructs';

const root = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { stage: string; origin: string }) {
    super(scope, id, props);
    const health = new NodejsFunction(this, 'Health', {
      entry: root('backend/src/modules/health/health.handler.ts'),
      projectRoot: root(''),
      depsLockFilePath: root('package-lock.json'),
      runtime: Runtime.NODEJS_22_X,
      timeout: Duration.seconds(10),
      environment: { STAGE: props.stage, ALLOWED_ORIGIN: props.origin },
      bundling: { format: OutputFormat.ESM },
    });
    const api = new HttpApi(this, 'Api', { corsPreflight: { allowOrigins: [props.origin] } });
    api.addRoutes({
      path: '/health',
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration('HealthRoute', health),
    });
    new CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint });
  }
}
