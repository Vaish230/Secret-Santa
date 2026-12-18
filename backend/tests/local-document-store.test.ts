import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeleteCommand, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, describe, expect, it } from 'vitest';
import { LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE, LocalDocumentStore } from '../src/shared/local-document-store';

describe('persistent local document store', () => {
  const directories: string[] = [];
  afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))); });

  const makeStore = async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sss-local-store-'));
    directories.push(directory);
    return new LocalDocumentStore(join(directory, 'secret-santa.json'));
  };

  it('seeds the three local users and demo data, persists changes across store instances, and resets safely', async () => {
    const store = await makeStore();
    const profile = await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: 'USER#local-organizer', SK: 'PROFILE' } })) as { Item?: Record<string, unknown> };
    expect(profile.Item).toMatchObject({ email: 'organizer@test.local', name: 'Local Organizer' });
    const event = await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: 'EVENT#local-demo-event', SK: 'META' } })) as { Item?: Record<string, unknown> };
    expect(event.Item).toMatchObject({ status: 'open', ownerUserId: 'local-organizer' });

    await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: {
      PK: 'EVENT#local-demo-event', SK: 'PRIVATE#local-participant-1', entityType: 'PRIVATE_QUESTIONNAIRE',
      userId: 'local-participant-1', answers: { giftPreferences: 'Books' },
    } }));
    const restarted = new LocalDocumentStore(store.filePath);
    const saved = await restarted.send(new GetCommand({ TableName: LOCAL_VAULT_TABLE, Key: { PK: 'EVENT#local-demo-event', SK: 'PRIVATE#local-participant-1' } })) as { Item?: Record<string, unknown> };
    expect(saved.Item?.answers).toEqual({ giftPreferences: 'Books' });

    await restarted.reset();
    const reset = await new LocalDocumentStore(store.filePath).send(new GetCommand({ TableName: LOCAL_VAULT_TABLE, Key: { PK: 'EVENT#local-demo-event', SK: 'PRIVATE#local-participant-1' } })) as { Item?: Record<string, unknown> };
    expect(reset.Item).toBeUndefined();
    const participant = await new LocalDocumentStore(store.filePath).send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: 'USER#local-participant-2', SK: 'PROFILE' } })) as { Item?: Record<string, unknown> };
    expect(participant.Item?.email).toBe('participant2@test.local');
  });

  it('serializes concurrent local writes and supports conditional writes and queries', async () => {
    const store = await makeStore();
    await Promise.all(Array.from({ length: 12 }, (_, index) => store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: { PK: 'ORG#concurrent', SK: `MEMBER#${index.toString().padStart(2, '0')}`, userId: `user-${index}` },
      ConditionExpression: 'attribute_not_exists(PK)',
    }))));
    const result = await store.send(new QueryCommand({
      TableName: LOCAL_MAIN_TABLE,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': 'ORG#concurrent', ':prefix': 'MEMBER#' },
    })) as { Items?: unknown[]; Count?: number };
    expect(result.Count).toBe(12);
    expect(result.Items).toHaveLength(12);
    await expect(store.send(new DeleteCommand({
      TableName: LOCAL_MAIN_TABLE, Key: { PK: 'ORG#concurrent', SK: 'MEMBER#00' }, ConditionExpression: 'attribute_not_exists(PK)',
    }))).rejects.toMatchObject({ name: 'ConditionalCheckFailedException' });
  });
});
