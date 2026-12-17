import { ArrowRight, Calendar, Gift, Link2, Sparkles, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { WinterGiftIllustration } from '../components/ui/FestiveIllustrations';
import { InputField, SelectField, TextAreaField } from '../components/ui/Input';

const TONES = ['Professional & Warm', 'Light-hearted', 'Competitive', 'Mixed'] as const;

export const CreateJoinEventPage = () => {
  const navigate = useNavigate();
  const [eventName, setEventName] = useState('Annual Engineering Gift Exchange 2026');
  const [environment, setEnvironment] = useState('Corporate / Office');
  const [tone, setTone] = useState<(typeof TONES)[number]>('Professional & Warm');
  const [minBudget, setMinBudget] = useState('500');
  const [maxBudget, setMaxBudget] = useState('1000');
  const [eventDate, setEventDate] = useState('2026-12-25');
  const [description, setDescription] = useState(
    'Join our annual winter gift exchange. Please keep gifts thoughtful, workplace-appropriate, and within the team budget.',
  );
  const [inviteLink, setInviteLink] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(`Draft prepared for "${eventName}" (${environment}). Navigating to event workspace…`);
    setTimeout(() => navigate('/events/evt-corp-2026'), 450);
  };

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    if (!inviteLink.trim()) {
      setFeedback('Please enter an organization invitation link or event code.');
      return;
    }
    navigate('/events/evt-corp-2026');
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
            Launch a new organization-wide Secret Santa event or join your team using an invitation
            link.
          </p>
        </div>
      </div>

      {feedback && (
        <Card
          style={{
            marginBottom: '1.5rem',
            background: 'var(--color-ice-50)',
            borderColor: 'var(--color-ice-300)',
            padding: '0.9rem 1.25rem',
          }}
        >
          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-navy-900)' }}>
            {feedback}
          </span>
        </Card>
      )}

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
                Configure guidelines, budget, and tone for your organization
              </p>
            </div>
          </div>

          <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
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

            <TextAreaField
              id="event-description"
              label="Event Guidelines & Description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <Button type="submit" variant="primary" size="lg" style={{ width: '100%' }}>
              <Sparkles size={17} />
              <span>Create Event</span>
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
                  Enter the invitation link shared by your event organizer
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

              <Button type="submit" variant="navy" size="lg" style={{ width: '100%' }}>
                <Link2 size={17} />
                <span>Join Event</span>
                <ArrowRight size={17} />
              </Button>
            </form>
          </Card>

          <Card dark style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
            <WinterGiftIllustration style={{ width: 108, height: 108, flexShrink: 0 }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <Badge tone="gold">Organization Ready</Badge>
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
