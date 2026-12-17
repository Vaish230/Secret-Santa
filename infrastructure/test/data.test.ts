import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { it } from 'vitest';
import { DataStack } from '../lib/data-stack';

it('defines four tables', () => {
  const stack = new DataStack(new App(), 'test', { stage: 'dev' });
  Template.fromStack(stack).resourceCountIs('AWS::DynamoDB::Table', 4);
}, 15000);
