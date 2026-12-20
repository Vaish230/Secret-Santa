import type { EventInvitation, EventSummary, OrganizationSummary } from '@sss/shared';
import { Calendar, Check, Plus, Settings, Share2, Users, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { PineTreeAccent } from '../components/ui/FestiveIllustrations';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateDisplay';
import { apiGet, apiPost } from '../api/client';
import { eventApiPath, eventDashboardUrl } from './event-route';

interface EventListItem extends EventSummary {
  organizationName?: string;
}

export const MyEventsPage = () => {
  const [events, setEvents] = useState<EventListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [organizations, standaloneEvents] = await Promise.all([
        apiGet<OrganizationSummary[]>('/orgs'),
        apiGet<EventSummary[]>('/events'),
      ]);
      const grouped = await Promise.all(organizations.map(async (organization) => ({
        organizationName: organization.name,
        events: await apiGet<EventSummary[]>(`/orgs/${encodeURIComponent(organization.id)}/events`),
      })));
      const groupEvents = grouped.flatMap(({ organizationName, events: organizationEvents }) =>
        organizationEvents.map((event) => ({ ...event, organizationName })));
      setEvents([...standaloneEvents.map((event) => ({ ...event })), ...groupEvents]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load events.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadEvents(); }, [loadEvents]);

  const handleShare = async (event: EventListItem) => {
    setError(null);
    setSharingId(event.id);
    try {
      const invitation = await apiPost<EventInvitation>(
        eventApiPath(event, '/invite'),
        {},
      );
      const link = `${window.location.origin}/events/new?invite=${encodeURIComponent(invitation.inviteCode)}`;
      if (!navigator.clipboard) throw new Error(`Invitation code: ${invitation.inviteCode}`);
      await navigator.clipboard.writeText(link);
      setCopiedId(event.id);
      window.setTimeout(() => setCopiedId((current) => current === event.id ? null : current), 2000);
    } catch (shareError) {
      setError(shareError instanceof Error ? shareError.message : 'Unable to create an event invitation.');
    } finally {
      setSharingId(null);
    }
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
            Keep track of Secret Santa events for your office, friends, and family in one place.
          </p>
        </div>
        <LinkButton to="/events/new" variant="primary">
          <Plus size={17} />
          <span>Create Event</span>
        </LinkButton>
      </div>

      {error ? <ErrorState message={error} /> : loading ? <LoadingState label="Loading your events…" /> : events.length === 0 ? (
        <EmptyState
          title="No events yet"
          description="Create an exchange directly or join one with an invitation code."
          action={<LinkButton to="/events/new" variant="primary"><Plus size={16} />Create Event</LinkButton>}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {events.map((event) => (
            <Card key={event.id} interactive>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', minWidth: 260, flex: 1 }}>
                  <div style={{ width: 72, height: 72, borderRadius: '16px', background: 'var(--bg-hero-gradient)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                    <PineTreeAccent style={{ width: 46, height: 56 }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                      <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>{event.name}</h2>
                      <Badge tone={event.status === 'open' ? 'active' : 'navy'}>{event.status}</Badge>
                    </div>
                    {event.organizationName && <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)', fontWeight: 500 }}>{event.organizationName}</p>}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.1rem', marginTop: '0.2rem', fontSize: 'var(--text-sm)', color: 'var(--color-ink-700)' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}><Calendar size={15} />{event.eventDate}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}><Users size={15} />{event.participantCount} Participants</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}><Wallet size={15} />{event.currency || 'INR'} {event.minBudget} – {event.maxBudget}</span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                  <LinkButton to={eventDashboardUrl(event, { orgName: event.organizationName })} variant="primary" size="sm">View Dashboard</LinkButton>
                  {event.canManage && event.status === 'open' && (
                    <button type="button" className="sss-btn sss-btn-outline sss-btn-sm" onClick={() => void handleShare(event)} disabled={sharingId === event.id}>
                      {copiedId === event.id ? <Check size={14} /> : <Share2 size={14} />}
                      <span>{sharingId === event.id ? 'Preparing…' : copiedId === event.id ? 'Copied' : 'Invite'}</span>
                    </button>
                  )}
                  {event.canManage && (
                    <LinkButton to={eventDashboardUrl(event, { orgName: event.organizationName, tab: 'settings' })} variant="outline" size="sm">
                      <Settings size={14} />
                      <span>Settings</span>
                    </LinkButton>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
