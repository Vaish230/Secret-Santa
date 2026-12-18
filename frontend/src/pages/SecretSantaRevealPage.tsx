import { Lock, ShieldCheck } from 'lucide-react';
import { LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { WinterGiftIllustration } from '../components/ui/FestiveIllustrations';

export const SecretSantaRevealPage = () => (
  <div className="sss-animate-in">
    <div className="sss-page-header">
      <div>
        <h1 className="sss-page-title">
          <Lock size={26} />
          <span>Your Secret Santa Assignment</span>
        </h1>
        <p className="sss-page-subtitle">Your gift details will appear here when the Host has prepared this event.</p>
      </div>
      <Badge tone="navy">
        <ShieldCheck size={14} />
        <span>Private assignment</span>
      </Badge>
    </div>

    <Card dark style={{ padding: '2.25rem' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '2rem', alignItems: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <WinterGiftIllustration style={{ width: '100%', maxWidth: 230, height: 'auto' }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '1rem' }}>
          <h2 style={{ fontSize: 'var(--text-2xl)', fontWeight: 800, color: '#ffffff' }}>No assignment yet</h2>
          <p style={{ color: 'var(--color-ice-200)', lineHeight: 1.6 }}>
            Matching is not available yet, so there is no recipient assigned to you. This page will show an assignment only after one has been generated for an event.
          </p>
          <LinkButton to="/events" variant="outline" size="lg">View my events</LinkButton>
        </div>
      </div>
    </Card>
  </div>
);
