export interface LocalTestAccount {
  accountId: string;
  userId: string;
  email: string;
  name: string;
}

export const LOCAL_TEST_ACCOUNTS: readonly LocalTestAccount[] = [
  { accountId: 'organizer', userId: 'local-organizer', email: 'organizer@test.local', name: 'Local Organizer' },
  { accountId: 'participant1', userId: 'local-participant-1', email: 'participant1@test.local', name: 'Local Participant 1' },
  { accountId: 'participant2', userId: 'local-participant-2', email: 'participant2@test.local', name: 'Local Participant 2' },
];

export const localTestAccount = (accountId: unknown): LocalTestAccount | undefined =>
  typeof accountId === 'string' ? LOCAL_TEST_ACCOUNTS.find((account) => account.accountId === accountId) : undefined;
