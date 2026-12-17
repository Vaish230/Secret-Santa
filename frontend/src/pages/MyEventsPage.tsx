import { Calendar, Check, Plus, Settings, Share2, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Button, LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { PineTreeAccent } from '../components/ui/FestiveIllustrations';
import { SAMPLE_EVENTS } from '../data/mockWorkspace';

export const MyEventsPage = () => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyLink = (eventId: string) => {
    const url = `${window.location.origin}/events/${eventId}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(eventId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <h1 className="sss-page-title">
            <Calendar size={28} />
            <span>My Events</span>
          </h1>
          <p className="sss-page-subtitle">
            Manage and track your organization&apos;s Secret Santa exchanges in one place.
          </p>
        </div>
        <LinkButton to="/events/new" variant="primary">
          <Plus size={17} />
          <span>Create Event</span>
        </LinkButton>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        {SAMPLE_EVENTS.map((evt) => (
          <Card key={evt.id} interactive>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1.25rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', minWidth: 260, flex: 1 }}>
                <div
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: '16px',
                    background: 'var(--bg-hero-gradient)',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  <PineTreeAccent style={{ width: 46, height: 56 }} />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>
                      {evt.name}
                    </h2>
                    <Badge tone={evt.status === 'Active' ? 'active' : 'navy'}>{evt.status}</Badge>
                  </div>
                  <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)', fontWeight: 500 }}>
                    {evt.organization} · {evt.environment}
                  </p>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '1.1rem',
                      marginTop: '0.2rem',
                      fontSize: 'var(--text-sm)',
                      color: 'var(--color-ink-700)',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Calendar size={15} /> {evt.date}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Users size={15} /> {evt.participantsCount} Participants
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Wallet size={15} /> {evt.budgetLabel}
                    </span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                <LinkButton to={`/events/${evt.id}`} variant="primary" size="sm">
                  View Dashboard
                </LinkButton>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleCopyLink(evt.id)}
                >
                  {copiedId === evt.id ? <Check size={14} /> : <Share2 size={14} />}
                  <span>{copiedId === evt.id ? 'Copied' : 'Share Link'}</span>
                </Button>
                <LinkButton to={`/events/${evt.id}?tab=settings`} variant="outline" size="sm">
                  <Settings size={14} />
                  <span>Settings</span>
                </LinkButton>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
