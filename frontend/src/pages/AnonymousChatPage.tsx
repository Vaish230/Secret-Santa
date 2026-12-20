import { Lock, MessageSquareLock, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { AnonymousChatConversation, AnonymousChatRelationship, AnonymousChatMessage } from '@sss/shared';
import { Link } from 'react-router';
import { apiGet, apiPost } from '../api/client';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { ErrorState, LoadingState } from '../components/ui/StateDisplay';
import { eventApiPath } from './event-route';

interface ChatResponse { conversations: AnonymousChatConversation[] }
interface ChatProps { eventId?: string; orgId?: string; embedded?: boolean }

const participantMessage = (cause: unknown) => {
  const message = cause instanceof Error ? cause.message : '';
  if (/not signed in|session has expired|sign in again/i.test(message)) return 'Your session has expired. Sign in again to use Anonymous Gift Chat.';
  if (/matching_not_generated|matching.*generat/i.test(message)) return 'The Host has not generated matching yet. Anonymous Gift Chat will be available afterward.';
  if (/forbidden|do not have access|not a participant/i.test(message)) return 'You do not have access to this event’s chat. Confirm that you joined the event with the right account.';
  if (/chat_unavailable|unavailable for this assignment/i.test(message)) return 'Chat is unavailable for this assignment right now. Refresh the event or contact the Host.';
  return 'Anonymous Gift Chat is temporarily unavailable. Please try again.';
};

export const AnonymousChatPage = ({ eventId, orgId, embedded = false }: ChatProps) => {
  const [conversations, setConversations] = useState<AnonymousChatConversation[]>([]);
  const [selected, setSelected] = useState<AnonymousChatRelationship | null>(null);
  const selectedRef = useRef<AnonymousChatRelationship | null>(null);
  const [unread, setUnread] = useState<Partial<Record<AnonymousChatRelationship, number>>>({});
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = eventId ? eventApiPath({ id: eventId, ...(orgId ? { orgId } : {}) }, '/chat') : null;

  const refresh = useCallback(async () => {
    if (!path) { setLoading(false); return; }
    setError(null);
    try {
      const response = await apiGet<ChatResponse>(path);
      setConversations(response.conversations);
      setSelected((current) => response.conversations.some((conversation) => conversation.relationship === current)
        ? current
        : response.conversations.find((conversation) => conversation.relationship === 'ASSIGNED_RECIPIENT')?.relationship ?? response.conversations[0]?.relationship ?? null);
    } catch (cause) {
      setError(participantMessage(cause));
    } finally { setLoading(false); }
  }, [path]);

  useEffect(() => { selectedRef.current = selected; }, [selected]);

  const refreshUnread = useCallback(async () => {
    if (!path) return;
    try {
      const response = await apiGet<{ unread: Array<{ relationship: AnonymousChatRelationship; count: number }> }>(`${path}/unread`);
      setUnread(Object.fromEntries(response.unread.map((item) => [item.relationship, item.count])));
    } catch { /* Keep the last known per-conversation counts if a poll fails. */ }
  }, [path]);

  useEffect(() => {
    void refresh();
    void refreshUnread();
    const timer = window.setInterval(() => {
      void refresh().then(async () => {
        if (path && selectedRef.current) await apiPost<{ markedRead: boolean }>(`${path}/read`, { relationship: selectedRef.current });
      });
      void refreshUnread();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [path, refresh, refreshUnread]);
  const active = conversations.find((chat) => chat.relationship === selected);

  useEffect(() => {
    if (!path || !selected || loading) return;
    void apiPost<{ markedRead: boolean }>(`${path}/read`, { relationship: selected }).catch((cause: unknown) => {
      setError(participantMessage(cause));
    });
  }, [path, selected, loading]);

  const handleSend = async (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!path || !selected || !text || sending) return;
    setSending(true); setError(null);
    try {
      await apiPost<{ message: AnonymousChatMessage }>(path, { relationship: selected, text });
      setDraft('');
      await refresh();
    } catch (cause) {
      setError(participantMessage(cause));
    } finally { setSending(false); }
  };

  return <div className="sss-animate-in">
    {!embedded && <div className="sss-page-header"><div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <h1 className="sss-page-title"><MessageSquareLock size={27} /><span>Anonymous Gift Chat</span></h1>
        <Badge tone="active"><ShieldCheck size={13} /><span>Identity Protected</span></Badge>
      </div>
      <p className="sss-page-subtitle">Send private messages with the participants in your active Secret Santa assignment.</p>
    </div></div>}
    {!path ? <Card><p>Select an event from your Events page and open Anonymous Gift Chat to access your active conversation.</p><Link to="/events">Go to Events</Link></Card> : loading ? <LoadingState label="Loading your anonymous conversations…" /> : error && conversations.length === 0 ? <ErrorState message={error} /> : conversations.length === 0 ? <Card><p>No active Secret Santa conversation is available for this event.</p></Card> : <Card style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ background: 'var(--bg-hero-gradient)', color: '#fff', padding: '1rem 1.4rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div><div style={{ fontWeight: 700 }}>Anonymous Gift Chat</div><div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ice-200)' }}>Only participants in this assignment can read this conversation.</div></div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <Button type="button" variant="outline" size="sm" onClick={() => void refresh()}><RefreshCw size={14} /><span>Refresh</span></Button>
          <Badge tone="navy"><Lock size={12} /> Private</Badge>
        </div>
      </div>
      {error && <div role="alert" style={{ padding: '0.75rem 1.25rem', color: 'var(--color-danger-700, #9b1c1c)' }}>{error}</div>}
      {conversations.length > 1 && <div role="group" aria-label="Choose anonymous conversation" style={{ display: 'flex', gap: '.5rem', padding: '1rem 1.25rem 0', flexWrap: 'wrap' }}>
        {conversations.map((conversation) => {
          const label = conversation.relationship === 'YOUR_SECRET_SANTA' ? 'Your Secret Santa' : 'Your recipient';
          return <Button key={conversation.relationship} type="button" variant={selected === conversation.relationship ? 'primary' : 'outline'} aria-pressed={selected === conversation.relationship} onClick={() => setSelected(conversation.relationship)}>
            <span>{label}</span>{(unread[conversation.relationship] ?? 0) > 0 && <span aria-label={`${unread[conversation.relationship]} unread messages`}> · {unread[conversation.relationship]}</span>}
          </Button>;
        })}
      </div>}
      <div aria-live="polite" style={{ padding: '1.35rem', display: 'flex', flexDirection: 'column', gap: '0.9rem', minHeight: 300, maxHeight: 420, overflowY: 'auto', background: 'var(--color-ice-50)' }}>
        {!active?.messages.length ? <p style={{ margin: 'auto', color: 'var(--color-ink-500)' }}>No messages yet. Send a note to start the conversation.</p> : active.messages.map((message) => {
          const isMine = message.sender === 'You';
          return <div key={message.messageId} style={{ alignSelf: isMine ? 'flex-end' : 'flex-start', maxWidth: '78%', background: isMine ? 'var(--bg-navy-gradient)' : '#fff', color: isMine ? '#fff' : 'var(--color-ink-900)', padding: '0.85rem 1.05rem', borderRadius: isMine ? '16px 16px 4px 16px' : '16px 16px 16px 4px', boxShadow: 'var(--shadow-sm)', border: isMine ? 'none' : '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.7rem', fontWeight: 600, opacity: 0.75, marginBottom: '0.25rem' }}>{message.sender} · {new Date(message.createdAt).toLocaleString()}</div>
            <div style={{ fontSize: 'var(--text-sm)', overflowWrap: 'anywhere' }}>{message.text}</div>
          </div>;
        })}
      </div>
      <form onSubmit={(event) => void handleSend(event)} style={{ display: 'flex', gap: '0.75rem', padding: '1rem 1.25rem', background: '#fff', borderTop: '1px solid var(--border-subtle)' }}>
        <input aria-label="Anonymous message" className="sss-input" placeholder="Write an anonymous message…" value={draft} maxLength={2000} onChange={(event) => setDraft(event.target.value)} disabled={sending} />
        <Button type="submit" variant="primary" disabled={sending || !draft.trim()}><Send size={16} /><span>{sending ? 'Sending…' : 'Send'}</span></Button>
      </form>
    </Card>}
  </div>;
};
