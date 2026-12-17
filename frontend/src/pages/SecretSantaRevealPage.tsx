import { Lock, MessageSquareLock, ShieldCheck, Sparkles, UserCheck, Wallet } from 'lucide-react';
import { LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { WinterGiftIllustration } from '../components/ui/FestiveIllustrations';

export const SecretSantaRevealPage = () => {
  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <h1 className="sss-page-title">
            <Lock size={26} />
            <span>Your Secret Santa Assignment</span>
          </h1>
          <p className="sss-page-subtitle">
            Confidential recipient assignment for Annual Engineering &amp; Product Gift Exchange 2026.
          </p>
        </div>
        <Badge tone="active">
          <ShieldCheck size={14} />
          <span>Encrypted &amp; Private</span>
        </Badge>
      </div>

      <Card dark style={{ padding: '2.25rem' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '2rem',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <WinterGiftIllustration style={{ width: '100%', maxWidth: 230, height: 'auto' }} />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ice-200)', fontWeight: 600 }}>
              You are gifting to
            </span>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '1rem',
                background: 'rgba(255, 255, 255, 0.1)',
                border: '1px solid rgba(165, 198, 250, 0.25)',
                borderRadius: 'var(--radius-lg)',
                padding: '1.1rem 1.25rem',
              }}
            >
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: '50%',
                  background: 'var(--color-ice-100)',
                  color: 'var(--color-navy-900)',
                  display: 'grid',
                  placeItems: 'center',
                  fontWeight: 800,
                  fontSize: 'var(--text-lg)',
                  flexShrink: 0,
                }}
              >
                SK
              </div>
              <div>
                <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 800, color: '#ffffff' }}>
                  Sneha Kulkarni
                </div>
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ice-200)' }}>
                  Product Design · Preferences: Minimalist desk essentials, coffee, design books
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: 'var(--text-sm)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: '#fde68a' }}>
                <Wallet size={16} /> Gift Budget: ₹500 – ₹1,000
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: 'var(--color-ice-200)' }}>
                <UserCheck size={16} /> Only you can view this assignment
              </span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', marginTop: '0.5rem' }}>
              <LinkButton to="/gift-ideas" variant="ai" size="lg">
                <Sparkles size={17} />
                <span>Explore Gift Suggestions</span>
              </LinkButton>
              <LinkButton to="/chat" variant="outline" size="lg">
                <MessageSquareLock size={17} />
                <span>Anonymous Gift Chat</span>
              </LinkButton>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
};
