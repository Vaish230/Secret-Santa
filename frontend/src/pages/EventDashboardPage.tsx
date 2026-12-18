import {
  Calendar,
  ClipboardList,
  Eye,
  Gift,
  LayoutDashboard,
  Loader2,
  MessageCircle,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Star,
  Users,
} from 'lucide-react';
import type { EventInvitation, EventParticipant, EventQuestionnaireAnswerResponse, EventQuestionnaireAnswers, EventSummary, OrganizationSummary, QuestionnaireCustomAnswer, QuestionnaireCustomQuestion, QuestionnaireCustomQuestionType, UpdateEventInput } from '@sss/shared';
import { useCallback, useEffect, useReducer, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useNavigate } from 'react-router';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../api/client';
import { Button, LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { InputField, TextAreaField } from '../components/ui/Input';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateDisplay';
import { GiftProfileView } from './GiftProfileView';
import { dashboardTabUrl, EMPTY_QUESTIONNAIRE_ANSWERS, hydrateQuestionnaireAnswers, initialQuestionnaireProfileUiState, questionnaireAnswerInput, questionnaireProfileUiReducer, questionnaireViewMode, visibleLegacyQuestionnaireAnswers } from './questionnaire-profile';

type DashboardTab =
  | 'overview'
  | 'participants'
  | 'questionnaire'
  | 'restrictions'
  | 'assignments'
  | 'gift-ideas'
  | 'reveal-party'
  | 'gift-chat'
  | 'settings';

type CustomQuestionDraft = Omit<QuestionnaireCustomQuestion, 'id'> & { id?: string };

const INTEREST_OPTIONS = ['Technology', 'Sports', 'Reading', 'Music', 'Travel', 'Fitness', 'Cooking', 'Art', 'Gaming', 'Photography', 'Other'];
const GIFT_CATEGORY_OPTIONS = ['Technology and gadgets', 'Books and stationery', 'Fashion and accessories', 'Food and gourmet', 'Sports and fitness', 'Home and lifestyle', 'Experiences', 'Personalised gifts', 'Other'];
const COLOUR_OPTIONS = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Black', 'White', 'Brown', 'Other'];
const AVOID_OPTIONS = ['Perfumes', 'Clothing', 'Food', 'Decorative items', 'Technology', 'Other'];
const CUSTOM_TYPES: { value: QuestionnaireCustomQuestionType; label: string }[] = [
  { value: 'short-text', label: 'Short text' }, { value: 'long-text', label: 'Long text' },
  { value: 'single-choice', label: 'Single choice' }, { value: 'multiple-choice', label: 'Multiple choice' },
  { value: 'dropdown', label: 'Dropdown' }, { value: 'number', label: 'Number' },
];

const QuestionnaireChoices = ({ id, title, options, selected, onChange }: { id: string; title: string; options: string[]; selected: string[]; onChange: (value: string[]) => void }) => (
  <fieldset className="sss-questionnaire-fieldset">
    <legend>{title}</legend>
    <div className="sss-questionnaire-options">
      {options.map((option) => {
        const checked = selected.includes(option);
        return <label key={option} className={`sss-questionnaire-option${checked ? ' is-selected' : ''}`}>
          <input id={`${id}-${option.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} type="checkbox" checked={checked} onChange={() => onChange(checked ? selected.filter((item) => item !== option) : [...selected, option])} />
          <span>{option}</span>
        </label>;
      })}
    </div>
  </fieldset>
);

const SIDEBAR_ITEMS: { id: DashboardTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'participants', label: 'Participants', icon: Users },
  { id: 'questionnaire', label: 'Questionnaire', icon: ClipboardList },
  { id: 'restrictions', label: 'Restrictions', icon: ShieldAlert },
  { id: 'assignments', label: 'Assignments', icon: Gift },
  { id: 'gift-ideas', label: 'Gift Ideas', icon: Sparkles },
  { id: 'reveal-party', label: 'Reveal Party', icon: Star },
  { id: 'gift-chat', label: 'Anonymous Gift Chat', icon: MessageCircle },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const EventDashboardPage = () => {
  const { eventId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedOrgId = searchParams.get('orgId');
  const initialTab = (searchParams.get('tab') as DashboardTab) || 'overview';
  const [activeTab, setActiveTab] = useState<DashboardTab>(initialTab);
  const [event, setEvent] = useState<EventSummary | null>(null);
  const [organizationName, setOrganizationName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [participantsLoading, setParticipantsLoading] = useState(false);
  const [participants, setParticipants] = useState<EventParticipant[]>([]);
  const [ownParticipantId, setOwnParticipantId] = useState('');
  const [participantName, setParticipantName] = useState('');
  const [answers, setAnswers] = useState<EventQuestionnaireAnswers>(EMPTY_QUESTIONNAIRE_ANSWERS);
  const [giftProfileState, dispatchGiftProfile] = useReducer(questionnaireProfileUiReducer, initialQuestionnaireProfileUiState);
  const [customQuestions, setCustomQuestions] = useState<QuestionnaireCustomQuestion[]>([]);
  const [customQuestionDraft, setCustomQuestionDraft] = useState<CustomQuestionDraft[]>([]);
  const [questionnaireLoading, setQuestionnaireLoading] = useState(false);
  const [questionnaireSaving, setQuestionnaireSaving] = useState(false);
  const [editForm, setEditForm] = useState<UpdateEventInput | null>(null);

  const changeTab = (tab: DashboardTab) => {
    setActiveTab(tab);
    window.history.replaceState(window.history.state, '', dashboardTabUrl(window.location.href, tab));
  };

  const loadEvent = useCallback(async () => {
    if (!eventId) {
      setError('Event id is missing.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (requestedOrgId) {
        const found = await apiGet<EventSummary>(
          `/orgs/${encodeURIComponent(requestedOrgId)}/events/${encodeURIComponent(eventId)}`,
        );
        setEvent(found);
        setOrganizationName(searchParams.get('orgName') ?? found.orgId);
      } else {
        const orgs = await apiGet<OrganizationSummary[]>('/orgs');
        const grouped = await Promise.all(orgs.map(async (organization) => ({
          name: organization.name,
          events: await apiGet<EventSummary[]>(`/orgs/${encodeURIComponent(organization.id)}/events`),
        })));
        const match = grouped.flatMap((group) => group.events.map((item) => ({ ...item, organizationName: group.name })))
          .find((item) => item.id === eventId);
        if (!match) throw new Error('Event not found or you do not have access to it.');
        setEvent(match);
        setOrganizationName(match.organizationName);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load event.');
      setEvent(null);
    } finally {
      setLoading(false);
    }
  }, [eventId, requestedOrgId, searchParams]);

  useEffect(() => { void loadEvent(); }, [loadEvent]);

  useEffect(() => {
    if (activeTab !== 'participants' || !event?.canManage) return;
    let active = true;
    setParticipantsLoading(true);
    apiGet<{ participants?: EventParticipant[] }>(
      `/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}/participants`,
    ).then((result) => { if (active) setParticipants(result.participants ?? []); })
      .catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load participants.'); })
      .finally(() => { if (active) setParticipantsLoading(false); });
    return () => { active = false; };
  }, [activeTab, event]);

  useEffect(() => {
    if (activeTab !== 'questionnaire' || !event) return;
    let active = true;
    setQuestionnaireLoading(true);
    setError(null);
    dispatchGiftProfile({ type: 'loaded', hasSavedAnswers: false });
    setAnswers(EMPTY_QUESTIONNAIRE_ANSWERS);
    const basePath = `/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}`;
    const loads: Promise<unknown>[] = [apiGet<{ questions: QuestionnaireCustomQuestion[] }>(`${basePath}/questionnaire/definition`)];
    if (event.isParticipant) {
      loads.push(apiGet<{ answers: EventQuestionnaireAnswerResponse | null }>(`${basePath}/questionnaire/me`));
      loads.push(apiGet<{ displayName: string }>(`${basePath}/participants/me`));
    }
    Promise.all(loads).then((results) => {
      if (!active) return;
      const definition = results[0] as { questions: QuestionnaireCustomQuestion[] };
      setCustomQuestions(definition.questions ?? []);
      setCustomQuestionDraft(definition.questions ?? []);
      if (event.isParticipant) {
        const response = results[1] as { answers: EventQuestionnaireAnswerResponse | null };
        const participant = results[2] as { userId: string; displayName: string };
        setAnswers(hydrateQuestionnaireAnswers(response.answers));
        dispatchGiftProfile({ type: 'loaded', hasSavedAnswers: response.answers != null });
        setParticipantName(participant.displayName ?? '');
        setOwnParticipantId(participant.userId);
      }
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load questionnaire.');
    }).finally(() => { if (active) setQuestionnaireLoading(false); });
    return () => { active = false; };
  }, [activeTab, event]);

  useEffect(() => {
    if (event) setEditForm({
      name: event.name,
      description: event.description ?? '',
      eventDate: event.eventDate,
      participationDeadline: event.participationDeadline,
      minBudget: event.minBudget,
      maxBudget: event.maxBudget,
    });
  }, [event]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!event || !editForm) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await apiPatch<Partial<EventSummary>>(
        `/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}/manage`,
        editForm,
      );
      setEvent((current) => current ? { ...current, ...updated } : current);
      setActionNotice('Event settings saved.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save event settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleInvite = async () => {
    if (!event) return;
    setInviteLoading(true);
    setError(null);
    try {
      const invitation = await apiPost<EventInvitation>(
        `/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}/invite`, {},
      );
      const link = `${window.location.origin}/events/new?invite=${encodeURIComponent(invitation.inviteCode)}`;
      if (!navigator.clipboard) throw new Error(`Clipboard unavailable. Invitation code: ${invitation.inviteCode}`);
      await navigator.clipboard.writeText(link);
      setActionNotice(`Invitation link copied. Code: ${invitation.inviteCode}`);
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : 'Unable to create invitation.');
    } finally {
      setInviteLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!event || !window.confirm('Delete this draft or cancelled event?')) return;
    setSaving(true);
    setError(null);
    try {
      await apiDelete(`/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}/manage`);
      navigate('/events');
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Unable to delete event.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveParticipant = async (userId: string) => {
    if (!event || !window.confirm('Remove this participant from the event? Their private questionnaire response will also be deleted.')) return;
    setError(null);
    try {
      await apiDelete(`/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}/participants/${encodeURIComponent(userId)}`);
      setParticipants((current) => current.filter((participant) => participant.userId !== userId));
      setEvent((current) => current ? { ...current, participantCount: Math.max(0, current.participantCount - 1) } : current);
      setActionNotice('Participant removed.');
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Unable to remove participant.');
    }
  };

  const handleParticipantUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!event) return;
    setQuestionnaireSaving(true);
    setError(null);
    try {
      await apiPatch(`/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}/participants/me`, { displayName: participantName.trim() });
      setActionNotice('Participant information updated.');
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Unable to update participant information.');
    } finally { setQuestionnaireSaving(false); }
  };

  const handleQuestionnaireSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!event) return;
    for (const question of customQuestions) {
      const answer = answers.customAnswers[question.id];
      const empty = answer === undefined || (typeof answer === 'string' && !answer.trim()) || (Array.isArray(answer) && answer.length === 0);
      if (question.required && empty) {
        setError(`Answer the required question: ${question.prompt}`);
        return;
      }
    }
    setQuestionnaireSaving(true);
    setError(null);
    try {
      const basePath = `/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}`;
      const result = await apiPut<{ answers: EventQuestionnaireAnswers }>(`${basePath}/questionnaire/me`, questionnaireAnswerInput(answers));
      setAnswers(result.answers);
      dispatchGiftProfile({ type: 'saved' });
      setActionNotice('Your Gift Profile has been saved.');
      if (event.canManage) setParticipants((current) => current.map((participant) => participant.userId === ownParticipantId ? { ...participant, questionnaireStatus: 'SUBMITTED' } : participant));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save questionnaire.');
    } finally { setQuestionnaireSaving(false); }
  };

  const handleCustomQuestionsSave = async () => {
    if (!event) return;
    setQuestionnaireSaving(true);
    setError(null);
    try {
      const questions = customQuestionDraft
        .map((question) => ({ ...question, prompt: question.prompt.trim() }))
        .filter((question) => question.prompt.length > 0);
      const result = await apiPut<{ questions: QuestionnaireCustomQuestion[] }>(
        `/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}/questionnaire/definition`,
        { questions },
      );
      setCustomQuestions(result.questions);
      setCustomQuestionDraft(result.questions);
      const allowedIds = new Set(result.questions.map((question) => question.id));
      setAnswers((current) => ({ ...current, customAnswers: Object.fromEntries(Object.entries(current.customAnswers).filter(([id]) => allowedIds.has(id))) }));
      setActionNotice('Custom questions saved. Participants can now answer them.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save custom questions.');
    } finally { setQuestionnaireSaving(false); }
  };

  if (loading) return <LoadingState label="Loading event details…" />;
  if (error && !event) return <ErrorState message={error} />;
  if (!event) return <EmptyState title="Event unavailable" description="This event could not be found or you do not have permission to view it." action={<LinkButton to="/events" variant="primary">Back to events</LinkButton>} />;

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            <h1 className="sss-page-title">Event Dashboard</h1>
            <Badge tone="active">{event.status}</Badge>
          </div>
          <p className="sss-page-subtitle">
            {event.name} · {organizationName}
          </p>
        </div>

        <Button variant="outline" disabled title="Assignments are not implemented yet.">
          <Eye size={16} />
          <span>Assignments unavailable</span>
        </Button>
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
                  onClick={() => changeTab(item.id)}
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
          {error && <ErrorState message={error} />}

          {activeTab === 'overview' && (
            <>
              <div className="sss-grid-4">
                <Card style={{ padding: '1.25rem', textAlign: 'center' }}>
                  <Users size={22} style={{ color: 'var(--color-navy-800)', marginBottom: '0.4rem' }} />
                  <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 800, color: 'var(--color-navy-900)' }}>
                    {event.participantCount}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Participants</div>
                </Card>

                <Card style={{ padding: '1.25rem', textAlign: 'center' }}>
                  <Gift size={22} style={{ color: 'var(--color-royal-600)', marginBottom: '0.4rem' }} />
                  <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 800, color: 'var(--color-navy-900)' }}>
                    ₹{event.minBudget} – ₹{event.maxBudget}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Gift Budget</div>
                </Card>

                <Card style={{ padding: '1.25rem', textAlign: 'center' }}>
                  <Calendar size={22} style={{ color: 'var(--color-pine-600)', marginBottom: '0.4rem' }} />
                  <div style={{ fontSize: 'var(--text-lg)', fontWeight: 800, color: 'var(--color-navy-900)' }}>
                    {event.eventDate}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Exchange Date</div>
                </Card>

                <Card style={{ padding: '1.25rem', textAlign: 'center' }}>
                  <ShieldAlert size={22} style={{ color: 'var(--color-gold-500)', marginBottom: '0.4rem' }} />
                  <div style={{ fontSize: 'var(--text-lg)', fontWeight: 800, color: 'var(--color-navy-900)' }}>
                    {event.participationDeadline}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Join Deadline</div>
                </Card>
              </div>

              <Card>
                <h2 style={{ fontSize: 'var(--text-lg)', color: 'var(--color-navy-900)', marginBottom: '0.9rem' }}>
                  Quick Actions
                </h2>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <Button variant="outline" onClick={() => changeTab('restrictions')}>
                    <ShieldAlert size={16} />
                    <span>Add Restrictions</span>
                  </Button>
                  <Button
                    variant="outline"
                    disabled
                    title="Matching has not been implemented."
                  >
                    <Loader2 size={16} />
                    <span>Matching unavailable</span>
                  </Button>
                  {event.canManage && event.status === 'open' && <Button variant="navy" onClick={() => void handleInvite()} disabled={inviteLoading}>
                    <Send size={16} />
                    <span>{inviteLoading ? 'Preparing invite…' : 'Invite Colleagues'}</span>
                  </Button>}
                  <LinkButton to="/gift-ideas" variant="ai">
                    <Sparkles size={16} />
                    <span>Open Gift Ideas</span>
                  </LinkButton>
                </div>
              </Card>
            </>
          )}

          {activeTab === 'participants' && event.canManage && (
            <Card>
              <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', marginBottom: '0.75rem' }}>Participants</h2>
              {participantsLoading ? <LoadingState label="Loading participants…" /> : participants.length === 0 ? <p style={{ color: 'var(--color-ink-500)' }}>No participants have joined yet.</p> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {participants.map((participant) => <div key={participant.userId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', padding: '0.75rem', borderBottom: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                      <span>{participant.displayName || participant.userId}</span>
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Joined {new Date(participant.joinedAt).toLocaleDateString()}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <Badge tone={participant.questionnaireStatus === 'SUBMITTED' ? 'active' : 'gold'}>{participant.questionnaireStatus === 'SUBMITTED' ? 'Questionnaire complete' : 'Questionnaire pending'}</Badge>
                      <Button type="button" variant="outline" size="sm" onClick={() => void handleRemoveParticipant(participant.userId)}>Remove</Button>
                    </div>
                  </div>)}
                </div>
              )}
            </Card>
          )}

          {activeTab === 'participants' && !event.canManage && (
            <ErrorState message="Participant details are visible to event Hosts and Group Admins." />
          )}

          {activeTab === 'questionnaire' && (
            <>
              {questionnaireLoading ? <LoadingState label="Loading questionnaire…" /> : (
                <>
                  {event.canManage && (
                    <Card>
                        <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', marginBottom: '0.5rem' }}>Custom Questions</h2>
                      <p style={{ color: 'var(--color-ink-500)', marginBottom: '0.8rem' }}>Add up to ten typed questions. Existing question IDs stay the same when you edit them.</p>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                        {customQuestionDraft.map((question, index) => (
                          <div key={question.id ?? `new-question-${index}`} style={{ display: 'flex', alignItems: 'flex-end', gap: '0.8rem', flexWrap: 'wrap' }}>
                            <div style={{ flex: '1 1 260px' }}>
                              <InputField
                                id={`custom-question-${index}`}
                                label={`Question ${index + 1}`}
                                value={question.prompt}
                                maxLength={200}
                                onChange={(e) => setCustomQuestionDraft((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, prompt: e.target.value } : item))}
                              />
                            </div>
                            <div style={{ flex: '1 1 180px' }}>
                              <label className="sss-label" htmlFor={`custom-question-type-${index}`}>Answer type</label>
                              <select id={`custom-question-type-${index}`} className="sss-input" value={question.type} onChange={(e) => setCustomQuestionDraft((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, type: e.target.value as QuestionnaireCustomQuestionType, options: ['single-choice', 'multiple-choice', 'dropdown'].includes(e.target.value) ? item.options ?? [] : undefined } : item))}>
                                {CUSTOM_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                              </select>
                            </div>
                            {['single-choice', 'multiple-choice', 'dropdown'].includes(question.type) && <div style={{ flex: '1 1 220px' }}>
                              <InputField id={`custom-question-options-${index}`} label="Answer options (comma separated)" value={(question.options ?? []).join(', ')} onChange={(e) => setCustomQuestionDraft((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, options: e.target.value.split(',').map((option) => option.trim()).filter(Boolean) } : item))} />
                            </div>}
                            {question.type === 'number' && <div className="sss-grid-2" style={{ flex: '1 1 240px' }}>
                              <InputField id={`custom-question-min-${index}`} label="Minimum" type="number" value={question.minValue ?? ''} onChange={(e) => setCustomQuestionDraft((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, minValue: e.target.value === '' ? undefined : Number(e.target.value) } : item))} />
                              <InputField id={`custom-question-max-${index}`} label="Maximum" type="number" value={question.maxValue ?? ''} onChange={(e) => setCustomQuestionDraft((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, maxValue: e.target.value === '' ? undefined : Number(e.target.value) } : item))} />
                            </div>}
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', paddingBottom: '0.7rem' }}>
                              <input
                                type="checkbox"
                                checked={question.required}
                                onChange={(e) => setCustomQuestionDraft((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, required: e.target.checked } : item))}
                              />
                              Required
                            </label>
                            <Button type="button" variant="ghost" disabled={questionnaireSaving} onClick={() => setCustomQuestionDraft((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</Button>
                          </div>
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <Button type="button" variant="outline" disabled={questionnaireSaving || customQuestionDraft.length >= 10} onClick={() => setCustomQuestionDraft((current) => [...current, { prompt: '', type: 'short-text', required: false }])}>Add Question</Button>
                        <Button type="button" variant="navy" disabled={questionnaireSaving} onClick={() => void handleCustomQuestionsSave()}>{questionnaireSaving ? 'Saving…' : 'Save Custom Questions'}</Button>
                      </div>
                    </Card>
                  )}
                  {event.isParticipant ? (
                    <>
                      <Card>
                        <form onSubmit={handleParticipantUpdate} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                          <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>Participant Information</h2>
                          <InputField id="participant-display-name" label="Name shown to the event Host" hint="This name is visible to the event Host and other event members. Your questionnaire answers remain private." value={participantName} onChange={(e) => setParticipantName(e.target.value)} required maxLength={100} />
                          <Button type="submit" variant="outline" disabled={questionnaireSaving}>{questionnaireSaving ? 'Saving…' : 'Update Participant Information'}</Button>
                        </form>
                      </Card>
                      {questionnaireViewMode(giftProfileState) === 'saved' ? (
                        <GiftProfileView answers={answers} questions={customQuestions} onEdit={() => { dispatchGiftProfile({ type: 'edit' }); setActionNotice(null); setError(null); }} />
                      ) : <Card>
                        <form onSubmit={handleQuestionnaireSave} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                          <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>Your Gift Preferences</h2>
                          <p style={{ color: 'var(--color-ink-500)' }}>Only you can read or edit these answers. The event Host can see whether you have submitted the questionnaire.</p>
                          <p className="sss-questionnaire-help">Every preference is optional unless marked Required.</p>
                          <section className="sss-questionnaire-section"><h3>About you</h3>
                            <QuestionnaireChoices id="interest" title="Interests" options={INTEREST_OPTIONS} selected={answers.interests} onChange={(interests) => setAnswers((current) => ({ ...current, interests }))} />
                            {answers.interests.includes('Other') && <InputField id="interests-other" label="Other interests (required)" value={answers.interestsOther ?? ''} maxLength={300} onChange={(e) => setAnswers((current) => ({ ...current, interestsOther: e.target.value }))} required />}
                            <QuestionnaireChoices id="hobby" title="Hobbies" options={['Board games', 'Crafts', 'Gardening', 'Reading', 'Running', 'Baking', 'Collecting', 'Other']} selected={answers.hobbies} onChange={(hobbies) => setAnswers((current) => ({ ...current, hobbies }))} />
                            {answers.hobbies.includes('Other') && <InputField id="hobbies-other" label="Other hobbies (required)" value={answers.hobbiesOther ?? ''} maxLength={300} onChange={(e) => setAnswers((current) => ({ ...current, hobbiesOther: e.target.value }))} required />}
                          </section>
                          <section className="sss-questionnaire-section"><h3>Gift preferences</h3>
                            <QuestionnaireChoices id="gift-category" title="Preferred gift categories" options={GIFT_CATEGORY_OPTIONS} selected={answers.preferredGiftCategories} onChange={(preferredGiftCategories) => setAnswers((current) => ({ ...current, preferredGiftCategories }))} />
                            {answers.preferredGiftCategories.includes('Other') && <InputField id="gift-category-other" label="Other gift category (required)" value={answers.preferredGiftCategoriesOther ?? ''} maxLength={300} onChange={(e) => setAnswers((current) => ({ ...current, preferredGiftCategoriesOther: e.target.value }))} required />}
                            <QuestionnaireChoices id="colour" title="Favourite colours" options={COLOUR_OPTIONS} selected={answers.favouriteColours} onChange={(favouriteColours) => setAnswers((current) => ({ ...current, favouriteColours }))} />
                            {answers.favouriteColours.includes('Other') && <InputField id="colour-other" label="Other colour (required)" value={answers.favouriteColoursOther ?? ''} maxLength={200} onChange={(e) => setAnswers((current) => ({ ...current, favouriteColoursOther: e.target.value }))} required />}
                          </section>
                          <section className="sss-questionnaire-section"><h3>Things to avoid</h3>
                            <QuestionnaireChoices id="avoid" title="Gift categories or items to avoid" options={AVOID_OPTIONS} selected={answers.giftCategoriesToAvoid} onChange={(giftCategoriesToAvoid) => setAnswers((current) => ({ ...current, giftCategoriesToAvoid }))} />
                            <TextAreaField id="gift-avoidance-details" label="Additional details (optional)" rows={2} maxLength={1000} value={answers.giftAvoidanceDetails ?? ''} onChange={(e) => setAnswers((current) => ({ ...current, giftAvoidanceDetails: e.target.value }))} />
                          </section>
                          <section className="sss-questionnaire-section"><h3>More about you</h3>
                          <TextAreaField id="additional-information" label="Additional information (optional)" rows={3} maxLength={2000} value={answers.additionalInformation} onChange={(e) => setAnswers((current) => ({ ...current, additionalInformation: e.target.value }))} />
                          </section>
                          {customQuestions.length > 0 && <section className="sss-questionnaire-section"><h3>Questions from your Host</h3>
                            {customQuestions.map((question) => {
                              const value = answers.customAnswers[question.id];
                              const setAnswer = (answer: QuestionnaireCustomAnswer | undefined) => setAnswers((current) => {
                                const customAnswers = { ...current.customAnswers };
                                if (answer === undefined || answer === '') delete customAnswers[question.id]; else customAnswers[question.id] = answer;
                                return { ...current, customAnswers };
                              });
                              const label = <span>{question.prompt} <small>{question.required ? 'Required' : 'Optional'}</small></span>;
                              if (question.type === 'single-choice' || question.type === 'dropdown') return <label className="sss-questionnaire-custom" key={question.id}><span>{label}</span><select className="sss-input" required={question.required} value={typeof value === 'string' ? value : ''} onChange={(e) => setAnswer(e.target.value || undefined)}><option value="">Choose an answer</option>{(question.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
                              if (question.type === 'multiple-choice') return <div className="sss-questionnaire-custom" key={question.id}><strong>{label}</strong><QuestionnaireChoices id={`custom-${question.id}`} title="Choose all that apply" options={question.options ?? []} selected={Array.isArray(value) ? value : []} onChange={(selected) => setAnswer(selected)} />{question.required && <small>Select at least one option.</small>}</div>;
                              if (question.type === 'number') return <label className="sss-questionnaire-custom" key={question.id}><span>{label}</span><input className="sss-input" type="number" required={question.required} min={question.minValue} max={question.maxValue} value={typeof value === 'number' ? value : ''} onChange={(e) => setAnswer(e.target.value === '' ? undefined : Number(e.target.value))} /></label>;
                              if (question.type === 'long-text') return <div className="sss-questionnaire-custom" key={question.id}><TextAreaField id={`custom-${question.id}`} label={question.prompt} rows={3} maxLength={2000} value={typeof value === 'string' ? value : ''} onChange={(e) => setAnswer(e.target.value)} required={question.required} /><small>{question.required ? 'Required' : 'Optional'}</small></div>;
                              return <label className="sss-questionnaire-custom" key={question.id}><span>{label}</span><input className="sss-input" type="text" required={question.required} maxLength={200} value={typeof value === 'string' ? value : ''} onChange={(e) => setAnswer(e.target.value)} /></label>;
                            })}
                          </section>}
                          <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem', fontSize: 'var(--text-sm)' }}>
                            <input type="checkbox" checked={answers.consentToShareGiftPreferences} onChange={(e) => setAnswers((current) => ({ ...current, consentToShareGiftPreferences: e.target.checked }))} />
                            <span>Allow permitted gift preferences to be shared with your assigned Secret Santa if recipient sharing becomes available. Your answers stay private in the meantime.</span>
                          </label>
                          {Object.keys(visibleLegacyQuestionnaireAnswers(answers.legacyAnswers)).length > 0 && <details className="sss-questionnaire-legacy"><summary>Earlier answers saved before this questionnaire update</summary><p>These answers are preserved. Update the new questions above; earlier text remains available here.</p><pre>{JSON.stringify(visibleLegacyQuestionnaireAnswers(answers.legacyAnswers), null, 2)}</pre></details>}
                          {answers.updatedAt && <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Last saved {new Date(answers.updatedAt).toLocaleString()}</p>}
                          <Button type="submit" variant="primary" disabled={questionnaireSaving}>{questionnaireSaving ? 'Saving…' : 'Save My Preferences'}</Button>
                        </form>
                      </Card>}
                    </>
                  ) : !event.canManage ? <EmptyState title="Join this event first" description="Only registered participants can submit or edit questionnaire responses." /> : (
                    <Card><h2 style={{ color: 'var(--color-navy-900)' }}>Private participant answers</h2><p style={{ color: 'var(--color-ink-500)' }}>The event Host can see completion status in the Participants tab, but cannot read participant responses.</p></Card>
                  )}
                </>
              )}
            </>
          )}

          {activeTab === 'settings' && event.canManage && editForm && (
            <Card>
              <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>Event Settings</h2>
                <InputField id="event-edit-name" label="Event Name" value={editForm.name ?? ''} onChange={(e) => setEditForm((current) => current ? { ...current, name: e.target.value } : current)} required />
                <TextAreaField id="event-edit-description" label="Description" rows={3} value={editForm.description ?? ''} onChange={(e) => setEditForm((current) => current ? { ...current, description: e.target.value } : current)} />
                <div className="sss-grid-2">
                  <InputField id="event-edit-date" label="Exchange Date" type="date" value={editForm.eventDate ?? ''} onChange={(e) => setEditForm((current) => current ? { ...current, eventDate: e.target.value } : current)} required />
                  <InputField id="event-edit-deadline" label="Participation Deadline" type="date" value={editForm.participationDeadline ?? ''} onChange={(e) => setEditForm((current) => current ? { ...current, participationDeadline: e.target.value } : current)} required />
                  <InputField id="event-edit-min" label="Minimum Budget" type="number" min={0} value={editForm.minBudget ?? 0} onChange={(e) => setEditForm((current) => current ? { ...current, minBudget: Number(e.target.value) } : current)} required />
                  <InputField id="event-edit-max" label="Maximum Budget" type="number" min={0} value={editForm.maxBudget ?? 0} onChange={(e) => setEditForm((current) => current ? { ...current, maxBudget: Number(e.target.value) } : current)} required />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : 'Save Settings'}</Button>
                  {(event.status === 'draft' || event.status === 'cancelled') && <Button type="button" variant="outline" onClick={() => void handleDelete()} disabled={saving}>Delete Event</Button>}
                  {event.status === 'open' && <Button type="button" variant="navy" onClick={() => void handleInvite()} disabled={inviteLoading}>{inviteLoading ? 'Preparing…' : 'Create Invitation'}</Button>}
                </div>
              </form>
            </Card>
          )}

          {(activeTab === 'settings' || activeTab === 'participants') && !event.canManage && (
            <ErrorState message="Only the event Host or a Group Admin can manage these event details." />
          )}

          {activeTab !== 'overview' && activeTab !== 'settings' && activeTab !== 'participants' && activeTab !== 'questionnaire' && (
            <Card>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', textTransform: 'capitalize' }}>
                  {activeTab.replace('-', ' ')}
                </h2>
                <Badge tone="navy">Not available yet</Badge>
              </div>
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-700)', marginBottom: '1.25rem' }}>
                This event feature does not have a backend workflow yet.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                <LinkButton to="/events" variant="primary" size="sm">Back to Events</LinkButton>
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
