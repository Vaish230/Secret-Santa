import { describe, expect, it } from 'vitest';
import { shouldShowNewChatToast, totalUnreadMessages } from './unread-chat-notifications';

describe('anonymous chat unread notifications', () => {
  it('shows one toast when the persisted unread total increases and no duplicate when polling repeats it', () => {
    const total = totalUnreadMessages([{ count: 1 }]);
    expect(shouldShowNewChatToast(0, total, false)).toBe(true);
    expect(shouldShowNewChatToast(total, total, false)).toBe(false);
    expect(shouldShowNewChatToast(total, total, false)).toBe(false);
  });

  it('does not show a toast while the chat is open', () => {
    expect(shouldShowNewChatToast(0, 1, true)).toBe(false);
  });

  it('sums deduplicated per-conversation unread totals', () => {
    expect(totalUnreadMessages([{ count: 1 }, { count: 2 }])).toBe(3);
  });
});
