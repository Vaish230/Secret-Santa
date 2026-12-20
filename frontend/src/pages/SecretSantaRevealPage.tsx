import { Lock, ShieldCheck } from 'lucide-react';
import type { EventAssignmentView, EventSummary, OrganizationSummary } from '@sss/shared';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { apiGet } from '../api/client';
import { LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { WinterGiftIllustration } from '../components/ui/FestiveIllustrations';
import { LoadingState } from '../components/ui/StateDisplay';
import { PrivateAssignmentCard } from './PrivateAssignmentCard';
import { eventApiPath, eventDashboardUrl } from './event-route';
import { validAssignmentForEvent } from './participant-reveal';

export const SecretSantaRevealPage = () => {
  const { eventId } = useParams();
  const [searchParams] = useSearchParams();
  const requestedOrgId = searchParams.get('orgId');
  const requestedOrgName = searchParams.get('orgName');
  const [assignment, setAssignment] = useState<EventAssignmentView | null>(null);
  const [loading, setLoading] = useState(Boolean(eventId));
  const [error, setError] = useState<string | null>(null);
  const [resolvedOrgId, setResolvedOrgId] = useState<string | null>(requestedOrgId);

  useEffect(() => {
    if (!eventId) {
      setLoading(false);
      setAssignment(null);
      setError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    const load = async () => {
      let path: string;
      if (requestedOrgId) path = `/orgs/${encodeURIComponent(requestedOrgId)}/events/${encodeURIComponent(eventId)}/assignment/me`;
      else {
        try {
          const standalone = await apiGet<EventSummary>(`/events/${encodeURIComponent(eventId)}`);
          if (active) setResolvedOrgId(standalone.orgId ?? null);
          path = eventApiPath(standalone, '/assignment/me');
        } catch {
          // Older group-linked reveal links may omit orgId; resolve them through the legacy group list.
          const organizations = await apiGet<OrganizationSummary[]>('/orgs');
          const grouped = await Promise.all(organizations.map((org) =>
            apiGet<EventSummary[]>(`/orgs/${encodeURIComponent(org.id)}/events`),
          ));
          const match = grouped.flat().find((item) => item.id === eventId);
          if (!match?.orgId) throw new Error('Event not found or you do not have access to it.');
          if (active) setResolvedOrgId(match.orgId);
          path = eventApiPath(match, '/assignment/me');
        }
      }
      if (requestedOrgId && active) setResolvedOrgId(requestedOrgId);
      const data = await apiGet<EventAssignmentView>(path);
      if (!validAssignmentForEvent(data, eventId)) throw new Error('Your assignment is unavailable or does not include a valid recipient name. Please retry.');
      if (active) setAssignment(data);
    };

    load()
      .catch((loadError: unknown) => {
        if (!active) return;
        setAssignment(null);
        setError(loadError instanceof Error ? loadError.message : 'Unable to load your assignment.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [eventId, requestedOrgId]);

  const backToEventUrl = eventId
    ? eventDashboardUrl({ id: eventId, ...(resolvedOrgId ? { orgId: resolvedOrgId } : {}) }, { orgName: requestedOrgName ?? undefined })
    : '/events';

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <h1 className="sss-page-title">
            <Lock size={26} />
            <span>Your Secret Santa Assignment</span>
          </h1>
          <p className="sss-page-subtitle">
            {assignment ? assignment.eventName : 'Your gift details will appear here when the Host has prepared this event.'}
          </p>
        </div>
        <Badge tone="navy">
          <ShieldCheck size={14} />
          <span>Private assignment</span>
        </Badge>
      </div>

      {loading ? (
        <LoadingState label="Revealing your private assignment…" />
      ) : assignment ? (
        <PrivateAssignmentCard assignment={assignment} action={<LinkButton to={backToEventUrl} variant="outline" size="lg" style={{ marginTop: '1.25rem' }}>Back to Event Dashboard</LinkButton>} />
      ) : (
        <Card dark style={{ padding: '2.25rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '2rem', alignItems: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <WinterGiftIllustration style={{ width: '100%', maxWidth: 230, height: 'auto' }} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '1rem' }}>
              <h2 style={{ fontSize: 'var(--text-2xl)', fontWeight: 800, color: '#ffffff' }}>No assignment yet</h2>
              <p style={{ color: 'var(--color-ice-200)', lineHeight: 1.6 }}>
                {error ?? 'Select an event from My Events to view your private Secret Santa assignment once matching has been generated.'}
              </p>
              <LinkButton to={eventId ? backToEventUrl : '/events'} variant="outline" size="lg">
                {eventId ? 'Back to Event Dashboard' : 'View my events'}
              </LinkButton>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};
