import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { assertLocalTestingConfiguration } from '../modules/auth/local-token';
import { LocalDocumentStore } from './local-document-store';

const localMode = process.env.LOCAL_TEST_MODE === '1';
if (localMode) assertLocalTestingConfiguration(process.env.STAGE, process.env.LOCAL_TEST_MODE, process.env.NODE_ENV);

let activeClient = localMode
  ? new LocalDocumentStore(process.env.LOCAL_DATA_FILE || undefined) as unknown as DynamoDBDocumentClient
  : DynamoDBDocumentClient.from(new DynamoDBClient({}), {
      marshallOptions: { removeUndefinedValues: true },
    });

export const dynamo = {
  send: (...args: unknown[]) => activeClient.send(...(args as [never])),
} as unknown as DynamoDBDocumentClient;

export const setDynamoClientForTests = (client: LocalDocumentStore): void => {
  if (process.env.NODE_ENV !== 'test' || process.env.LOCAL_TEST_MODE !== '1' || process.env.STAGE !== 'local') {
    throw new Error('Test data clients can only be configured in local test mode.');
  }
  activeClient = client as unknown as DynamoDBDocumentClient;
};
