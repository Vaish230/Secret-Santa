import {
  CheckCircle2,
  Eye,
  Gift,
  LayoutDashboard,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Star,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Button, LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { SAMPLE_EVENTS } from '../data/mockWorkspace';

type DashboardTab =
  | 'overview'
  | 'participants'
  | 'restrictions'
  | 'assignments'
  | 'gift-ideas'
  | 'reveal-party'
  | 'settings';

const SIDEBAR_ITEMS: { id: DashboardTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'participants', label: 'Participants', icon: Users },
  { id: 'restrictions', label: 'Restrictions', icon: ShieldAlert },
  { id: 'assignments', label: 'Assignments', icon: Gift },
  { id: 'gift-ideas', label: 'Gift Ideas', icon: Sparkles },
  { id: 'reveal-party', label: 'Reveal Party', icon: Star },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const EventDashboardPage = () => {
  const { eventId } = useParams();
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as DashboardTab) || 'overview';
  const [activeTab, setActiveTab] = useState<DashboardTab>(initialTab);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const event = SAMPLE_EVENTS.find((e) => e.id === eventId) ??
    SAMPLE_EVENTS[0] ?? {
      id: 'evt-corp-2026',
      name: 'Annual Engineering & Product Gift Exchange 2026',
      organization: 'Acme Corp — Technology Division',
      environment: 'Corporate / Office',
      tone: 'Professional & Warm',
      status: 'Active' as const,
      date: '25 Dec, 2026',
      participantsCount: 24,
      restrictionsCount: 4,
      budgetLabel: '₹500 – ₹1,000',
      drawStatus: 'Generated' as const,
    };

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            <h1 className="sss-page-title">Event Dashboard</h1>
            <Badge tone="active">{event.status}</Badge>
          </div>
          <p className="sss-page-subtitle">
            {event.name} · {event.organization}
          </p>
        </div>

        <LinkButton to={`/events/${event.id}/reveal`} variant="primary">
          <Eye size={16} />
          <span>View My Assignment</span>
        </LinkButton>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(210px, 240px) 1fr',
          gap: '1.5rem',
          alignItems: 'start',
        }}
        className="sss-dashboard-grid"
      >
        {/* Sidebar Navigation */}
        <Card dark style={{ padding: '1rem' }}>
          <nav aria-label="Event dashboard sections" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.65rem',
                    padding: '0.68rem 0.9rem',
                    borderRadius: '12px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 600,
                    textAlign: 'left',
                    color: '#ffffff',
                    background: isActive ? 'var(--bg-crimson-gradient)' : 'transparent',
                    boxShadow: isActive ? 'var(--shadow-glow-red)' : 'none',
                    transition: 'background var(--transition-fast)',
                  }}
                >
                  <Icon size={17} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </Card>

        {/* Main Dashboard Panel */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {actionNotice && (
            <Card style={{ padding: '0.85rem 1.25rem', background: 'var(--color-ice-50)' }}>
              <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-navy-900)' }}>
                {actionNotice}
              </span>
            </Card>
          )}

          {activeTab === 'overview' && (
            <>
              <div className="sss-grid-4">
                <Card style={{ padding: '1.25rem', textAlign: 'center' }}>
                  <Users size={22} style={{ color: 'var(--color-navy-800)', marginBottom: '0.4rem' }} />
                  <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 800, color: 'var(--color-navy-900)' }}>
                    {event.participantsCount}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Participants</div>
                </Card>

                <Card style={{ padding: '1.25rem', textAlign: 'center' }}>
                  <ShieldAlert size={22} style={{ color: 'var(--color-royal-600)', marginBottom: '0.4rem' }} />
                  <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 800, color: 'var(--color-navy-900)' }}>
                    {event.restrictionsCount}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Restrictions</div>
                </Card>

                <Card style={{ padding: '1.25rem', textAlign: 'center' }}>
                  <CheckCircle2 size={22} style={{ color: 'var(--color-pine-600)', marginBottom: '0.4rem' }} />
                  <div style={{ fontSize: 'var(--text-lg)', fontWeight: 800, color: 'var(--color-navy-900)' }}>
                    Draw {event.drawStatus}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Privacy Verified</div>
                </Card>

                <Card style={{ padding: '1.25rem', textAlign: 'center' }}>
                  <Star size={22} style={{ color: 'var(--color-gold-500)', marginBottom: '0.4rem' }} />
                  <div style={{ fontSize: 'var(--text-lg)', fontWeight: 800, color: 'var(--color-navy-900)' }}>
                    {event.date}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Reveal Date</div>
                </Card>
              </div>

              <Card>
                <h2 style={{ fontSize: 'var(--text-lg)', color: 'var(--color-navy-900)', marginBottom: '0.9rem' }}>
                  Quick Actions
                </h2>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <Button variant="outline" onClick={() => setActiveTab('restrictions')}>
                    <ShieldAlert size={16} />
                    <span>Add Restrictions</span>
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setActionNotice('Draw integrity verified. Ready for Phase 5 backend matching.')}
                  >
                    <RefreshCw size={16} />
                    <span>Regenerate Draw</span>
                  </Button>
                  <Button
                    variant="navy"
                    onClick={() => setActionNotice('Organization invite link copied to clipboard.')}
                  >
                    <Send size={16} />
                    <span>Invite Colleagues</span>
                  </Button>
                  <LinkButton to="/gift-ideas" variant="ai">
                    <Sparkles size={16} />
                    <span>Open AI Gift Ideas</span>
                  </LinkButton>
                </div>
              </Card>
            </>
          )}

          {activeTab !== 'overview' && (
            <Card>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', textTransform: 'capitalize' }}>
                  {activeTab.replace('-', ' ')}
                </h2>
                <Badge tone="navy">Phase 1 Workspace Shell</Badge>
              </div>
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-700)', marginBottom: '1.25rem' }}>
                This section will connect to the live DynamoDB &amp; matching service in upcoming
                feature phases. You can already explore dedicated pages for Reveal, AI Gift Ideas,
                and AI Reveal Party from the quick links below.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                <LinkButton to={`/events/${event.id}/reveal`} variant="primary" size="sm">
                  Go to Secret Santa Reveal
                </LinkButton>
                <LinkButton to="/gift-ideas" variant="ai" size="sm">
                  Go to AI Gift Ideas
                </LinkButton>
                <LinkButton to="/reveal-party" variant="outline" size="sm">
                  Go to AI Reveal Party
                </LinkButton>
              </div>
            </Card>
          )}
        </div>
      </div>

      <style>{`
        @media (max-width: 820px) {
          .sss-dashboard-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </div>
  );
};
