import { ArrowRight, Calendar, Gift, Link2, Sparkles, Users } from 'lucide-react';
import type { CreateEventInput, EventSummary, OrganizationSummary } from '@sss/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { apiGet, apiPost } from '../api/client';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { WinterGiftIllustration } from '../components/ui/FestiveIllustrations';
import { InputField, SelectField, TextAreaField } from '../components/ui/Input';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateDisplay';

const TONES = ['Professional & Warm', 'Light-hearted', 'Competitive', 'Mixed'] as const;
const dateAfter = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const inviteCodeFromInput = (input: string) => {
  const value = input.trim();
  if (!value) return '';
  try {
    const url = new URL(value);
    const queryCode = url.searchParams.get('invite');
    if (queryCode) return queryCode.trim();
    const joinPath = url.pathname.match(/\/join\/([^/]+)\/?$/i);
    return (joinPath?.[1] ?? '').trim();
  } catch {
    return value;
  }
};

export const CreateJoinEventPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [organizationsLoading, setOrganizationsLoading] = useState(true);
  const [organizationsError, setOrganizationsError] = useState<string | null>(null);
  const [eventName, setEventName] = useState('');
  const [environment, setEnvironment] = useState('Corporate / Office');
  const [tone, setTone] = useState<(typeof TONES)[number]>('Professional & Warm');
  const [minBudget, setMinBudget] = useState('500');
  const [maxBudget, setMaxBudget] = useState('1000');
  const [eventDate, setEventDate] = useState(() => dateAfter(30));
  const [participationDeadline, setParticipationDeadline] = useState(() => dateAfter(20));
  const [description, setDescription] = useState('');
  const [inviteLink, setInviteLink] = useState(() => searchParams.get('invite') ?? '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const manageableOrganizations = organizations.filter((item) => item.role === 'organisation-administrator' || item.role === 'event-organizer');

  useEffect(() => {
    let active = true;
    apiGet<OrganizationSummary[]>('/orgs')
      .then((items) => {
        if (!active) return;
        setOrganizations(items);
        const selectable = items.find((item) => item.role === 'organisation-administrator' || item.role === 'event-organizer');
        if (selectable) setOrganizationId(selectable.id);
      })
      .catch((loadError: unknown) => {
        if (active) setOrganizationsError(loadError instanceof Error ? loadError.message : 'Unable to load groups.');
      })
      .finally(() => { if (active) setOrganizationsLoading(false); });
    return () => { active = false; };
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const input: CreateEventInput = {
        name: eventName.trim(),
        description: description.trim(),
        eventDate,
        participationDeadline,
        minBudget: Number(minBudget),
        maxBudget: Number(maxBudget),
        rules: `Environment: ${environment}\nTone: ${tone}`,
      };
      const created = await apiPost<EventSummary>(`/orgs/${organizationId}/events`, input);
      const organizationName = manageableOrganizations.find((item) => item.id === created.orgId)?.name ?? created.orgId;
      navigate(`/events/${created.id}?orgId=${encodeURIComponent(created.orgId)}&orgName=${encodeURIComponent(organizationName)}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Unable to create event.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    const inviteCode = inviteCodeFromInput(inviteLink);
    if (!inviteCode) {
      setError('Enter a valid event invitation code or invitation link.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const joined = await apiPost<{ eventId: string; orgId: string; joined: true }>('/events/join', { inviteCode });
      navigate(`/events/${joined.eventId}?orgId=${encodeURIComponent(joined.orgId)}`);
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : 'Unable to join event.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <h1 className="sss-page-title">
            <Gift size={28} />
            <span>Create or Join an Exchange</span>
          </h1>
          <p className="sss-page-subtitle">
            Host a Secret Santa event for your office, friends, or family, or join one with an invitation
            link.
          </p>
        </div>
      </div>

      {error && <div style={{ marginBottom: '1rem' }}><ErrorState message={error} /></div>}
      <div className="sss-grid-2" style={{ alignItems: 'start' }}>
        {/* Card 1: Create Event */}
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', marginBottom: '1.25rem' }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: '12px',
                background: 'var(--color-crimson-50)',
                color: 'var(--color-crimson-600)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <Calendar size={22} />
            </div>
            <div>
              <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>
                Create a Secret Santa Event
              </h2>
              <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>
                Set the event guidelines, budget, and tone for your group
              </p>
            </div>
          </div>

          <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {organizationsLoading ? <LoadingState label="Loading your groups…" /> : organizationsError ? <ErrorState message={organizationsError} /> : manageableOrganizations.length === 0 ? (
              <EmptyState title="Create or join a group first" description="Choose a group for your office, friends, or family before starting an exchange." />
            ) : (
              <SelectField id="event-organization" label="Group" value={organizationId} onChange={(e) => setOrganizationId(e.target.value)} required>
                {manageableOrganizations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </SelectField>
            )}
            <InputField
              id="event-name"
              label="Event Name *"
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              required
            />

            <SelectField
              id="event-env"
              label="Environment"
              value={environment}
              onChange={(e) => setEnvironment(e.target.value)}
            >
              <option value="Corporate / Office">Corporate / Office</option>
              <option value="Department / Team">Department / Team</option>
              <option value="Executive & Leadership">Executive & Leadership</option>
              <option value="College / University">College / University</option>
              <option value="Community / Club">Community / Club</option>
            </SelectField>

            <div className="sss-field">
              <span className="sss-label">Group Tone</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {TONES.map((item) => {
                  const selected = tone === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setTone(item)}
                      className={`sss-btn sss-btn-sm ${selected ? 'sss-btn-primary' : 'sss-btn-outline'}`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sss-grid-2" style={{ gap: '0.9rem' }}>
              <div className="sss-field">
                <label className="sss-label" htmlFor="budget-min">
                  Gift Budget Range (₹) *
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <input
                    id="budget-min"
                    type="number"
                    className="sss-input"
                    value={minBudget}
                    onChange={(e) => setMinBudget(e.target.value)}
                    min={0}
                  />
                  <span style={{ color: 'var(--color-ink-500)' }}>–</span>
                  <input
                    aria-label="Maximum budget"
                    type="number"
                    className="sss-input"
                    value={maxBudget}
                    onChange={(e) => setMaxBudget(e.target.value)}
                    min={0}
                  />
                </div>
              </div>

              <InputField
                id="event-date"
                label="Exchange Date *"
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                required
              />
            </div>

            <InputField
              id="event-deadline"
              label="Participation Deadline *"
              type="date"
              value={participationDeadline}
              onChange={(e) => setParticipationDeadline(e.target.value)}
              required
            />

            <TextAreaField
              id="event-description"
              label="Event Guidelines & Description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <Button type="submit" variant="primary" size="lg" style={{ width: '100%' }} disabled={submitting || organizationsLoading || !organizationId}>
              <Sparkles size={17} />
              <span>{submitting ? 'Creating…' : 'Create Event'}</span>
            </Button>
          </form>
        </Card>

        {/* Card 2: Join Event */}
        <div id="join" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', marginBottom: '1.25rem' }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: '12px',
                  background: 'var(--color-ice-100)',
                  color: 'var(--color-navy-800)',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <Users size={22} />
              </div>
              <div>
                <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>
                  Join an Existing Event
                </h2>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>
                  Enter the event invitation link or code shared by your Host
                </p>
              </div>
            </div>

            <form onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <InputField
                id="invite-link"
                label="Invitation Link or Event Code"
                placeholder="https://secretsantasorted.app/join/ACME-2026"
                value={inviteLink}
                onChange={(e) => setInviteLink(e.target.value)}
              />

              <Button type="submit" variant="navy" size="lg" style={{ width: '100%' }} disabled={submitting}>
                <Link2 size={17} />
                <span>{submitting ? 'Joining…' : 'Join Event'}</span>
                <ArrowRight size={17} />
              </Button>
            </form>
          </Card>

          <Card dark style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
            <WinterGiftIllustration style={{ width: 108, height: 108, flexShrink: 0 }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <Badge tone="gold">Group Ready</Badge>
              <h3 style={{ fontSize: 'var(--text-lg)', color: '#fff' }}>
                Built for Company Celebrations
              </h3>
              <p style={{ fontSize: 'var(--text-xs)', color: 'rgba(231, 240, 255, 0.84)' }}>
                Supports department-level exclusions, standardized budgets, and anonymous wishlist
                clarifications without exposing participant identities.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
