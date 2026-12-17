import { App } from 'aws-cdk-lib';
import { ApiStack } from '../lib/api-stack';
import { DataStack } from '../lib/data-stack';

const app = new App();
const stage: string = app.node.tryGetContext('stage') ?? 'dev';
const origin: string = app.node.tryGetContext('origin') ?? 'http://localhost:5173';
new DataStack(app, `sss-${stage}-data`, { stage });
new ApiStack(app, `sss-${stage}-api`, { stage, origin });
