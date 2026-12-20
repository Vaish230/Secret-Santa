// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnonymousChatPage } from './AnonymousChatPage';

const { apiGet, apiPost } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn() }));
vi.mock('../api/client', () => ({ apiGet, apiPost }));

const twoChats = [
  { relationship: 'YOUR_SECRET_SANTA', messages: [{ messageId: 'incoming', sender: 'Unknown', text: 'For you', createdAt: '2026-01-02T00:00:00Z' }] },
  { relationship: 'ASSIGNED_RECIPIENT', messages: [{ messageId: 'outgoing', sender: 'You', text: 'For them', createdAt: '2026-01-01T00:00:00Z' }] },
];
const unread = [{ relationship: 'YOUR_SECRET_SANTA', count: 3 }, { relationship: 'ASSIGNED_RECIPIENT', count: 1 }];

describe('Anonymous Gift Chat conversations', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

  it('switches between anonymous histories and keeps selection and unread counts associated during polling', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    apiGet.mockImplementation((path: string) => Promise.resolve(path.endsWith('/unread') ? { unread } : { conversations: twoChats }));
    apiPost.mockResolvedValue({ markedRead: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<AnonymousChatPage eventId="event-1" />);

    const incoming = await screen.findByRole('button', { name: /Your Secret Santa/ });
    const outgoing = screen.getByRole('button', { name: /Your recipient/ });
    expect(incoming.textContent).toContain('3');
    expect(outgoing.textContent).toContain('1');
    expect(screen.getByText('For them')).toBeTruthy();
    expect(screen.queryByText('For you')).toBeNull();
    expect(incoming.textContent).not.toMatch(/giver|recipientUserId|participant/i);

    await user.click(incoming);
    expect(screen.getByText('For you')).toBeTruthy();
    expect(screen.queryByText('For them')).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    await waitFor(() => expect(screen.getByRole('button', { name: /Your Secret Santa/ }).getAttribute('aria-pressed')).toBe('true'));
    expect(screen.getByText('For you')).toBeTruthy();
    expect(apiGet).toHaveBeenCalledWith(expect.stringContaining('/chat/unread'));
  });

  it('does not render a selector when only one conversation exists', async () => {
    apiGet.mockImplementation((path: string) => Promise.resolve(path.endsWith('/unread') ? { unread: [] } : { conversations: [twoChats[0]] }));
    render(<AnonymousChatPage eventId="event-1" />);
    await screen.findByText('For you');
    expect(screen.queryByRole('group', { name: 'Choose anonymous conversation' })).toBeNull();
  });
});
