import type { Health } from '@sss/shared';
import {
  ArrowRight,
  Gift,
  Lock,
  MessageSquareLock,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiGet } from '../api/client';
import { LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { WinterWonderlandScene } from '../components/ui/FestiveIllustrations';

const FEATURES = [
  {
    icon: Target,
    tone: 'navy' as const,
    title: 'Intelligent Matching',
    description:
      'Conflict-free derangement draws with department, manager, and pair exclusions built in.',
  },
  {
    icon: ShieldCheck,
    tone: 'active' as const,
    title: 'Privacy by Design',
    description:
      'Role-scoped visibility ensures organizers never see assignments unless explicitly permitted.',
  },
  {
    icon: Sparkles,
    tone: 'ai' as const,
    title: 'AI Gift Recommendations',
    description:
      'Curated, budget-aligned gift suggestions tailored to colleague wishlists and preferences.',
  },
  {
    icon: MessageSquareLock,
    tone: 'crimson' as const,
    title: 'Anonymous Communication',
    description:
      'Coordinate delivery details or clarify wishlist sizes through encrypted, identity-masked chat.',
  },
];

export const HomePage = () => {
  const [apiStatus, setApiStatus] = useState<'checking' | 'connected' | 'offline'>('checking');
  const [stage, setStage] = useState<string>('');

  useEffect(() => {
    apiGet<Health>('/health')
      .then((h) => {
        setStage(h.stage);
        setApiStatus('connected');
      })
      .catch(() => setApiStatus('offline'));
  }, []);

  return (
    <div className="sss-animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* Hero Section */}
      <Card
        dark
        style={{
          padding: '2.5rem',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '2rem',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', zIndex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <Badge tone="navy">Enterprise & Team Edition</Badge>
              <span
                role="status"
                style={{
                  fontSize: 'var(--text-xs)',
                  padding: '0.25rem 0.7rem',
                  borderRadius: 'var(--radius-pill)',
                  background: 'rgba(255, 255, 255, 0.12)',
                  color: '#e0f2fe',
                }}
              >
                {apiStatus === 'checking' && 'Connecting to platform…'}
                {apiStatus === 'connected' && `API Connected (${stage})`}
                {apiStatus === 'offline' && 'Preview Mode (API offline)'}
              </span>
            </div>

            <h1
              style={{
                fontSize: 'clamp(2rem, 3.8vw, 3rem)',
                fontWeight: 800,
                lineHeight: 1.12,
                color: '#ffffff',
              }}
            >
              Smart Matching.
              <br />
              Secret Assignments.
              <br />
              Perfect Gifts.
            </h1>

            <p
              style={{
                fontSize: 'var(--text-base)',
                color: 'rgba(231, 240, 255, 0.88)',
                maxWidth: '34rem',
              }}
            >
              Organize your company or team Secret Santa exchange with intelligent conflict-free
              matching, privacy-first assignments, and AI-curated gift recommendations.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', marginTop: '0.25rem' }}>
              <LinkButton to="/events/new" variant="primary" size="lg">
                <Gift size={18} />
                <span>Create Event</span>
                <ArrowRight size={17} />
              </LinkButton>
              <LinkButton to="/events/new#join" variant="outline" size="lg">
                <Lock size={17} />
                <span>Join Event</span>
              </LinkButton>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <WinterWonderlandScene style={{ width: '100%', maxWidth: 400, height: 'auto' }} />
          </div>
        </div>
      </Card>

      {/* Feature Cards */}
      <section aria-label="Platform capabilities">
        <div className="sss-grid-4">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card key={feature.title} interactive style={{ padding: '1.35rem' }}>
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: '12px',
                    background:
                      feature.tone === 'ai'
                        ? 'var(--color-ai-50)'
                        : feature.tone === 'crimson'
                          ? 'var(--color-crimson-50)'
                          : feature.tone === 'active'
                            ? 'var(--color-pine-50)'
                            : 'var(--color-ice-100)',
                    color:
                      feature.tone === 'ai'
                        ? 'var(--color-ai-600)'
                        : feature.tone === 'crimson'
                          ? 'var(--color-crimson-600)'
                          : feature.tone === 'active'
                            ? 'var(--color-pine-600)'
                            : 'var(--color-navy-800)',
                    display: 'grid',
                    placeItems: 'center',
                    marginBottom: '0.9rem',
                  }}
                >
                  <Icon size={21} />
                </div>
                <h2
                  style={{
                    fontSize: 'var(--text-base)',
                    fontWeight: 700,
                    color: 'var(--color-navy-900)',
                    marginBottom: '0.4rem',
                  }}
                >
                  {feature.title}
                </h2>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-500)' }}>
                  {feature.description}
                </p>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
};
