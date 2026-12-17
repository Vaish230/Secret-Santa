import { Lock, MessageSquareLock, Send, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';

interface ChatMessage {
  id: string;
  sender: 'santa' | 'recipient';
  text: string;
  timestamp: string;
}

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: 'm1',
    sender: 'santa',
    text: 'Hello Sneha! Quick anonymous question for your gift: do you prefer ceramic travel mugs or desk mugs?',
    timestamp: '10:15 AM',
  },
  {
    id: 'm2',
    sender: 'recipient',
    text: 'Hi Secret Santa! A ceramic desk mug with a lid would be great for the office.',
    timestamp: '10:22 AM',
  },
];

export const AnonymousChatPage = () => {
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [draft, setDraft] = useState('');

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    setMessages((prev) => [
      ...prev,
      {
        id: `m-${Date.now()}`,
        sender: 'santa',
        text: trimmed,
        timestamp: 'Just now',
      },
    ]);
    setDraft('');
  };

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h1 className="sss-page-title">
              <MessageSquareLock size={27} />
              <span>Anonymous Gift Chat</span>
            </h1>
            <Badge tone="active">
              <ShieldCheck size={13} />
              <span>Identity Protected</span>
            </Badge>
          </div>
          <p className="sss-page-subtitle">
            Coordinate delivery preferences or clarify wishlist details without revealing who you
            are.
          </p>
        </div>
      </div>

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {/* Chat Header */}
        <div
          style={{
            background: 'var(--bg-hero-gradient)',
            color: '#fff',
            padding: '1rem 1.4rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 'var(--text-base)' }}>
              Thread: Secret Santa #04 ↔ Sneha Kulkarni
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ice-200)' }}>
              Your name and email are hidden from the recipient until the Reveal Party
            </div>
          </div>
          <Badge tone="navy">
            <Lock size={12} /> End-to-End Masked
          </Badge>
        </div>

        {/* Message List */}
        <div
          style={{
            padding: '1.35rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.9rem',
            minHeight: 300,
            maxHeight: 420,
            overflowY: 'auto',
            background: 'var(--color-ice-50)',
          }}
        >
          {messages.map((msg) => {
            const isSanta = msg.sender === 'santa';
            return (
              <div
                key={msg.id}
                style={{
                  alignSelf: isSanta ? 'flex-end' : 'flex-start',
                  maxWidth: '78%',
                  background: isSanta ? 'var(--bg-navy-gradient)' : '#ffffff',
                  color: isSanta ? '#ffffff' : 'var(--color-ink-900)',
                  padding: '0.85rem 1.05rem',
                  borderRadius: isSanta ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                  boxShadow: 'var(--shadow-sm)',
                  border: isSanta ? 'none' : '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    opacity: 0.75,
                    marginBottom: '0.25rem',
                  }}
                >
                  {isSanta ? 'You (Anonymous Secret Santa)' : 'Sneha Kulkarni'} · {msg.timestamp}
                </div>
                <div style={{ fontSize: 'var(--text-sm)' }}>{msg.text}</div>
              </div>
            );
          })}
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSend}
          style={{
            display: 'flex',
            gap: '0.75rem',
            padding: '1rem 1.25rem',
            background: '#ffffff',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <input
            aria-label="Anonymous message"
            className="sss-input"
            placeholder="Send an anonymous note to clarify preferences or delivery…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="submit" variant="primary">
            <Send size={16} />
            <span>Send</span>
          </Button>
        </form>
      </Card>
    </div>
  );
};
