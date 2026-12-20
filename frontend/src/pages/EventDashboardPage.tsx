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
import type { EventInvitation, EventMatchingStatus, EventParticipant, EventQuestionnaireAnswerResponse, EventQuestionnaireAnswers, EventRestriction, EventSummary, FriendshipQuestionnaireView, OrganizationSummary, QuestionnaireCustomAnswer, QuestionnaireCustomQuestion, QuestionnaireCustomQuestionType, UpdateEventInput } from '@sss/shared';
import { useCallback, useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useNavigate } from 'react-router';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Button, LinkButton } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { InputField, TextAreaField } from '../components/ui/Input';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateDisplay';
import { HostIdentity } from '../components/HostIdentity';
import { GiftProfileView } from './GiftProfileView';
import { AnonymousChatPage } from './AnonymousChatPage';
import { eventApiPath, eventDashboardUrl, eventRevealUrl } from './event-route';
import { RevealPartyRoom } from './RevealPartyRoom';
import { FriendshipQuestionnairePage } from './FriendshipQuestionnairePage';
import { GiftIdeasPage } from './GiftIdeasPage';
import { GiftSubmissionPage } from './GiftSubmissionPage';
import { shouldShowNewChatToast, totalUnreadMessages } from './unread-chat-notifications';
import { dashboardTabUrl, EMPTY_QUESTIONNAIRE_ANSWERS, hydrateQuestionnaireAnswers, initialQuestionnaireProfileUiState, questionnaireAnswerInput, questionnaireProfileUiReducer, questionnaireViewMode, visibleLegacyQuestionnaireAnswers } from './questionnaire-profile';

type DashboardTab =
  | 'overview'
  | 'participants'
  | 'questionnaire'
  | 'friendship'
  | 'restrictions'
  | 'assignments'
  | 'gift-ideas'
  | 'gift-submission'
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

type ProgressSnapshot = { eventId: string; friendshipComplete: boolean; giftSubmitted: boolean };
const loadProgressSnapshot = async (event: EventSummary): Promise<ProgressSnapshot> => {
  if (!event.isParticipant) return { eventId: event.id, friendshipComplete: false, giftSubmitted: false };
  const friendshipRequest = apiGet<FriendshipQuestionnaireView>(eventApiPath(event, '/friendship-questionnaire'))
    .then((view) => {
      const submittedTargets = new Set(view.responses.map((response) => response.targetToken));
      return view.targets.length > 0 && view.targets.every((target) => submittedTargets.has(target.targetToken));
    }).catch(() => false);
  const giftRequest = event.hasAssignments
    ? apiGet<{ submitted: boolean }>(eventApiPath(event, '/gift-submission/me')).then((view) => view.submitted).catch(() => false)
    : Promise.resolve(false);
  const [friendshipComplete, giftSubmitted] = await Promise.all([friendshipRequest, giftRequest]);
  return { eventId: event.id, friendshipComplete, giftSubmitted };
};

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
  { id: 'friendship', label: 'Friendship Clues', icon: Sparkles },
  { id: 'restrictions', label: 'Restrictions', icon: ShieldAlert },
  { id: 'assignments', label: 'Assignments', icon: Gift },
  { id: 'gift-ideas', label: 'Gift Ideas', icon: Sparkles },
  { id: 'gift-chat', label: 'Anonymous Gift Chat', icon: MessageCircle },
  { id: 'gift-submission', label: 'Gift Submission', icon: Gift },
  { id: 'reveal-party', label: 'Reveal Party', icon: Star },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const buildProgressMilestones = (event: EventSummary, questionnaireDone: boolean, friendshipDone: boolean, giftSubmitted: boolean) => [
  { label: 'Joined event', done: event.isParticipant, owner: 'You' },
  { label: 'Gift preferences saved', done: questionnaireDone, owner: 'You' },
  { label: 'Friendship observations submitted or skipped', done: friendshipDone, owner: 'You' },
  { label: 'Matching generated', done: event.hasAssignments, owner: 'Event' },
  { label: 'Gift photo submitted', done: giftSubmitted, owner: 'You' },
  { label: 'Reveal Party completed', done: event.revealState === 'completed', owner: 'Event' },
];

export const ProgressTree = ({ event, questionnaireDone, friendshipDone, giftSubmitted }: {
  event: EventSummary;
  questionnaireDone: boolean;
  friendshipDone: boolean;
  giftSubmitted: boolean;
}) => {
  const milestones = buildProgressMilestones(event, questionnaireDone, friendshipDone, giftSubmitted);
  const completeCount = milestones.filter((item) => item.done).length;
  const bulbPositions = [[50, 22], [38, 39], [62, 39], [29, 58], [50, 58], [71, 58]];
  return <details className="sss-progress-tree" style={{ margin: '0 0 .9rem', padding: '.7rem', borderRadius: 12, background: 'rgba(255,255,255,.08)' }}>
    <summary aria-label={`Exchange progress: ${completeCount} of 6 milestones complete. Show milestone details.`} style={{ cursor: 'pointer', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '.55rem' }}>
      <svg aria-hidden="true" viewBox="0 0 100 100" width="46" height="50" style={{ flex: '0 0 auto' }}>
        <path d="M50 5 25 39h13L20 58h18L14 78h72L62 58h18L62 39h13z" fill="#167047" stroke="#b6e2c6" strokeWidth="2" strokeLinejoin="round" />
        <rect x="44" y="78" width="12" height="13" rx="2" fill="#9b5b36" />
        <path d="m50 1 2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z" fill="#ffd56a" />
        {bulbPositions.map(([cx, cy], index) => <circle key={index} cx={cx} cy={cy} r="4.2" fill={milestones[index]?.done ? '#ffe08a' : '#8da99b'} stroke={milestones[index]?.done ? '#fff3c4' : '#c8ddd1'} strokeWidth="1" style={{ transition: 'fill .35s ease, filter .35s ease', transitionDelay: `${index * 100}ms`, filter: milestones[index]?.done ? 'drop-shadow(0 0 4px #ffe08a)' : 'none' }} />)}
      </svg>
      <span>Exchange progress · {completeCount}/6</span>
    </summary>
    <ol aria-label="Exchange progress milestones" style={{ listStyle: 'none', margin: '.6rem 0 0', padding: 0, display: 'grid', gap: '.45rem' }}>
      {milestones.map((item, index) => <li key={item.label} style={{ display: 'grid', gridTemplateColumns: '20px 1fr', gap: '.45rem', alignItems: 'center', color: '#fff', fontSize: 'var(--text-xs)' }}>
        <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: '50%', justifySelf: 'center', background: item.done ? '#ffd56a' : 'rgba(255,255,255,.28)', boxShadow: item.done ? '0 0 11px #ffd56a' : 'none', transform: item.done ? 'scale(1.08)' : 'scale(1)', transition: 'background .35s ease, box-shadow .35s ease, transform .35s ease', transitionDelay: `${index * 100}ms` }} />
        <span>{item.label} <span style={{ color: 'var(--color-ice-200)' }}>· {item.owner}{index === 2 ? ' (optional)' : ''}</span></span>
      </li>)}
    </ol>
    <p style={{ margin: '.55rem 0 0', color: 'var(--color-ice-200)', fontSize: 'var(--text-xs)' }}>Progress reflects saved event data; it does not restrict navigation.</p>
    <style>{`@media(prefers-reduced-motion:reduce){.sss-progress-tree span,.sss-progress-tree svg circle{transition:none!important}}`}</style>
  </details>;
};

export const EventDashboardPage = () => {
  const { eventId } = useParams();
  const { user } = useAuth();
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
  const [myQuestionnaireStatus, setMyQuestionnaireStatus] = useState<'NOT_STARTED' | 'SUBMITTED' | null>(null);
  const [progressSnapshot, setProgressSnapshot] = useState<ProgressSnapshot | null>(null);
  const [answers, setAnswers] = useState<EventQuestionnaireAnswers>(EMPTY_QUESTIONNAIRE_ANSWERS);
  const [giftProfileState, dispatchGiftProfile] = useReducer(questionnaireProfileUiReducer, initialQuestionnaireProfileUiState);
  const [customQuestions, setCustomQuestions] = useState<QuestionnaireCustomQuestion[]>([]);
  const [customQuestionDraft, setCustomQuestionDraft] = useState<CustomQuestionDraft[]>([]);
  const [questionnaireLoading, setQuestionnaireLoading] = useState(false);
  const [questionnaireSaving, setQuestionnaireSaving] = useState(false);
  const [restrictions, setRestrictions] = useState<EventRestriction[]>([]);
  const [restrictionsLoading, setRestrictionsLoading] = useState(false);
  const [restrictionsSaving, setRestrictionsSaving] = useState(false);
  const [restrictionGiverId, setRestrictionGiverId] = useState('');
  const [restrictionExcludedId, setRestrictionExcludedId] = useState('');
  const [restrictionMutual, setRestrictionMutual] = useState(true);
  const [matchingStatus, setMatchingStatus] = useState<EventMatchingStatus | null>(null);
  const [matchingLoading, setMatchingLoading] = useState(false);
  const [matchingGenerating, setMatchingGenerating] = useState(false);
  const [editForm, setEditForm] = useState<UpdateEventInput | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [chatToast, setChatToast] = useState(false);
  const previousUnread = useRef<number | null>(null);
  const unreadPollInFlight = useRef(false);
  const updateRevealState = useCallback((state: EventSummary['revealState']) => {
    setEvent((current) => current && current.id === eventId ? { ...current, revealState: state } : current);
  }, [eventId]);

  const changeTab = (tab: DashboardTab) => {
    setActiveTab(tab);
    if (tab === 'gift-chat') setChatToast(false);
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
        setOrganizationName(searchParams.get('orgName') ?? found.orgId ?? '');
      } else {
        try {
          const standalone = await apiGet<EventSummary>(`/events/${encodeURIComponent(eventId)}`);
          setEvent(standalone);
          setOrganizationName('');
        } catch {
          // Older group-linked URLs may not have carried orgId; retain their previous lookup path.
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
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load event.');
      setEvent(null);
    } finally {
      setLoading(false);
    }
  }, [eventId, requestedOrgId, searchParams]);

  useEffect(() => { void loadEvent(); }, [loadEvent]);

  useEffect(() => { previousUnread.current = null; setUnreadChatCount(0); setChatToast(false); }, [event?.id]);

  useEffect(() => {
    if (!event?.isParticipant) return;
    let active = true;
    const pollUnread = async () => {
      if (unreadPollInFlight.current) return;
      unreadPollInFlight.current = true;
      try {
        const result = await apiGet<{ unread: Array<{ relationship: string; count: number }> }>(
          eventApiPath(event, '/chat/unread'),
        );
        if (!active) return;
        const total = totalUnreadMessages(result.unread);
        const previous = previousUnread.current;
        previousUnread.current = total;
        setUnreadChatCount(total);
        if (shouldShowNewChatToast(previous, total, activeTab === 'gift-chat')) {
          setChatToast(true);
          window.setTimeout(() => setChatToast(false), 4500);
        }
      } catch {
        if (active) setUnreadChatCount(0);
      } finally {
        unreadPollInFlight.current = false;
      }
    };
    void pollUnread();
    const timer = window.setInterval(() => void pollUnread(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [event?.id, event?.orgId, event?.isParticipant, activeTab]);

  useEffect(() => {
    if (!event?.isParticipant) {
      setMyQuestionnaireStatus(null);
      return;
    }
    let active = true;
    setMyQuestionnaireStatus(null);
    apiGet<{ questionnaireStatus: 'NOT_STARTED' | 'SUBMITTED' }>(
      eventApiPath(event, '/participants/me'),
    ).then((result) => { if (active) setMyQuestionnaireStatus(result.questionnaireStatus); })
      .catch(() => { if (active) setMyQuestionnaireStatus(null); });
    return () => { active = false; };
  }, [event?.id, event?.orgId, event?.isParticipant]);

  useEffect(() => {
    if (!event?.isParticipant) return;
    let active = true;
    void loadProgressSnapshot(event).then((snapshot) => { if (active) setProgressSnapshot(snapshot); });
    return () => { active = false; };
  }, [event]);

  useEffect(() => {
    if (activeTab !== 'participants' || !event) return;
    let active = true;
    setParticipantsLoading(true);
    apiGet<{ participants?: EventParticipant[] }>(
      eventApiPath(event, '/participants'),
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
    const basePath = eventApiPath(event);
    const loads: Promise<unknown>[] = [apiGet<{ questions: QuestionnaireCustomQuestion[] }>(`${basePath}/questionnaire/definition`)];
    if (event.isParticipant) {
      loads.push(apiGet<{ answers: EventQuestionnaireAnswerResponse | null }>(`${basePath}/questionnaire/me`));
    }
    Promise.all(loads).then((results) => {
      if (!active) return;
      const definition = results[0] as { questions: QuestionnaireCustomQuestion[] };
      setCustomQuestions(definition.questions ?? []);
      setCustomQuestionDraft(definition.questions ?? []);
      if (event.isParticipant) {
        const response = results[1] as { answers: EventQuestionnaireAnswerResponse | null };
        setAnswers(hydrateQuestionnaireAnswers(response.answers));
        dispatchGiftProfile({ type: 'loaded', hasSavedAnswers: response.answers != null });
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

  useEffect(() => {
    if (activeTab !== 'restrictions' || !event || !event.canManage) return;
    let active = true;
    setRestrictionsLoading(true);
    setError(null);
    const basePath = eventApiPath(event);
    Promise.all([
      apiGet<{ participants?: EventParticipant[] }>(`${basePath}/participants`),
      apiGet<{ restrictions: EventRestriction[] }>(`${basePath}/restrictions`),
      apiGet<EventMatchingStatus>(`${basePath}/matching`),
    ]).then(([participantResult, restrictionResult, statusResult]) => {
      if (!active) return;
      const list = participantResult.participants ?? [];
      setParticipants(list);
      setRestrictions(restrictionResult.restrictions ?? []);
      setMatchingStatus(statusResult);
      setEvent((current) => current && current.hasAssignments !== statusResult.generated ? { ...current, hasAssignments: statusResult.generated } : current);
      const selectable = list.filter((item): item is EventParticipant & { userId: string } => Boolean(item.userId));
      setRestrictionGiverId((current) => selectable.some((item) => item.userId === current) ? current : selectable[0]?.userId ?? '');
      setRestrictionExcludedId((current) => selectable.some((item) => item.userId === current) ? current : selectable[1]?.userId ?? selectable[0]?.userId ?? '');
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load restrictions.');
    }).finally(() => { if (active) setRestrictionsLoading(false); });
    return () => { active = false; };
  }, [activeTab, event?.id, event?.orgId, event?.canManage]);

  useEffect(() => {
    if (activeTab !== 'assignments' || !event || !event.canManage) return;
    let active = true;
    setMatchingLoading(true);
    setError(null);
    const basePath = eventApiPath(event);
    apiGet<EventMatchingStatus>(`${basePath}/matching`)
      .then((statusResult) => {
        if (!active) return;
        setMatchingStatus(statusResult);
        setEvent((current) => current && current.hasAssignments !== statusResult.generated ? { ...current, hasAssignments: statusResult.generated } : current);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load matching status.');
      })
      .finally(() => { if (active) setMatchingLoading(false); });
    return () => { active = false; };
  }, [activeTab, event?.id, event?.orgId, event?.canManage]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!event || !editForm) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await apiPatch<Partial<EventSummary>>(
        eventApiPath(event, '/manage'),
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

  const handleReopen = async () => {
    if (!event || event.status !== 'locked' || event.hasAssignments || !editForm) return;
    const todayUtc = new Date().toISOString().slice(0, 10);
    if (!editForm.participationDeadline || editForm.participationDeadline < todayUtc) {
      setError('Set the participation deadline to today or a future UTC date, then save before reopening.');
      return;
    }
    if (!window.confirm('Reopen this event for participants through the end of the selected UTC deadline date?')) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await apiPatch<Partial<EventSummary>>(eventApiPath(event, '/manage'), { status: 'open' });
      setEvent((current) => current ? { ...current, ...updated } : current);
      setActionNotice('Event reopened. Participants can join through the end of the deadline date (UTC).');
    } catch (reopenError) {
      setError(reopenError instanceof Error ? reopenError.message : 'Unable to reopen event.');
    } finally { setSaving(false); }
  };

  const handleInvite = async () => {
    if (!event) return;
    setInviteLoading(true);
    setError(null);
    try {
      const invitation = await apiPost<EventInvitation>(
        eventApiPath(event, '/invite'), {},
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
      await apiDelete(eventApiPath(event, '/manage'));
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
      await apiDelete(eventApiPath(event, `/participants/${encodeURIComponent(userId)}`));
      setParticipants((current) => current.filter((participant) => participant.userId !== userId));
      setEvent((current) => current ? { ...current, participantCount: Math.max(0, current.participantCount - 1) } : current);
      setActionNotice('Participant removed.');
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Unable to remove participant.');
    }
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
      const basePath = eventApiPath(event);
      const result = await apiPut<{ answers: EventQuestionnaireAnswers }>(`${basePath}/questionnaire/me`, questionnaireAnswerInput(answers));
      setAnswers(result.answers);
      setMyQuestionnaireStatus('SUBMITTED');
      dispatchGiftProfile({ type: 'saved' });
      setActionNotice('Your Gift Profile has been saved.');
      if (event.canManage) {
        void apiGet<{ participants?: EventParticipant[] }>(eventApiPath(event, '/participants'))
          .then((result) => setParticipants(result.participants ?? []))
          .catch(() => undefined);
      }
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
        eventApiPath(event, '/questionnaire/definition'),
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

  const handleAddRestriction = async (e: FormEvent) => {
    e.preventDefault();
    if (!event) return;
    if (!restrictionGiverId || !restrictionExcludedId) {
      setError('Select two participants to add a restriction.');
      return;
    }
    setRestrictionsSaving(true);
    setError(null);
    setActionNotice(null);
    try {
      const basePath = eventApiPath(event);
      const result = await apiPost<{ restrictions: EventRestriction[] }>(`${basePath}/restrictions`, {
        giverUserId: restrictionGiverId,
        excludedUserId: restrictionExcludedId,
        mutual: restrictionMutual,
      });
      setRestrictions(result.restrictions ?? []);
      setMatchingStatus((current) => current ? { ...current, exclusionCount: result.restrictions.length } : current);
      setActionNotice('Restriction added.');
    } catch (restrictionError) {
      setError(restrictionError instanceof Error ? restrictionError.message : 'Unable to add restriction.');
    } finally { setRestrictionsSaving(false); }
  };

  const handleRemoveRestriction = async (giverUserId: string, excludedUserId: string) => {
    if (!event) return;
    setRestrictionsSaving(true);
    setError(null);
    setActionNotice(null);
    try {
      const basePath = eventApiPath(event);
      await apiDelete(`${basePath}/restrictions/${encodeURIComponent(giverUserId)}/${encodeURIComponent(excludedUserId)}`);
      setRestrictions((current) => current.filter((item) => !(item.giverUserId === giverUserId && item.excludedUserId === excludedUserId)));
      setMatchingStatus((current) => current ? { ...current, exclusionCount: Math.max(0, current.exclusionCount - 1) } : current);
      setActionNotice('Restriction removed.');
    } catch (restrictionError) {
      setError(restrictionError instanceof Error ? restrictionError.message : 'Unable to remove restriction.');
    } finally { setRestrictionsSaving(false); }
  };

  const handleGenerateMatching = async () => {
    if (!event) return;
    if (!window.confirm('Generate Secret Santa matching now? Once generated, participants and restrictions are locked and pairings remain private.')) return;
    setMatchingGenerating(true);
    setError(null);
    setActionNotice(null);
    try {
      const basePath = eventApiPath(event);
      const statusResult = await apiPost<EventMatchingStatus>(`${basePath}/matching/generate`, {});
      setMatchingStatus(statusResult);
      setEvent((current) => current ? { ...current, hasAssignments: statusResult.generated } : current);
      setActionNotice('Secret Santa matching generated! Each participant can now view their own private assignment.');
    } catch (matchError) {
      setError(matchError instanceof Error ? matchError.message : 'Unable to generate Secret Santa matching.');
    } finally { setMatchingGenerating(false); }
  };

  const handleHostInclusionRematch = async () => {
    if (!event || !matchingStatus?.hostRematchRequired) return;
    const approved = window.confirm(
      'The Host is missing from the active draw. Including the Host requires generating a complete replacement draw. All previous assignments will be replaced only if the new draw succeeds. Continue?',
    );
    if (!approved) return;
    setMatchingGenerating(true);
    setError(null);
    setActionNotice(null);
    try {
      const basePath = eventApiPath(event);
      const status = await apiPost<EventMatchingStatus>(`${basePath}/matching/host-inclusion-rematch`, { confirmReplaceExistingDraw: true });
      setMatchingStatus(status);
      setActionNotice('The replacement draw including the Host is active. Participants can now reveal assignments from the new draw.');
      setEvent((current) => current ? { ...current, hasAssignments: status.generated } : current);
      const roster = await apiGet<{ participants?: EventParticipant[] }>(`${basePath}/participants`);
      setParticipants(roster.participants ?? []);
    } catch (rematchError) {
      setError(rematchError instanceof Error ? rematchError.message : 'Unable to include the Host in a replacement draw.');
    } finally { setMatchingGenerating(false); }
  };

  const refreshProgressMilestones = () => {
    if (!event) return;
    void loadProgressSnapshot(event).then(setProgressSnapshot);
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
          <p className="sss-page-subtitle">{event.name}{organizationName ? ` · ${organizationName}` : ''}</p>
        </div>

        {event.hasAssignments && event.isParticipant ? (
          <LinkButton to={eventRevealUrl(event, organizationName)} variant="primary">
            <Eye size={16} />
            <span>View My Assignment</span>
          </LinkButton>
        ) : event.hasAssignments ? (
          <Button variant="outline" disabled title="Only joined participants receive a private assignment.">
            <Eye size={16} />
            <span>Matching generated</span>
          </Button>
        ) : (
          <Button variant="outline" onClick={() => changeTab('assignments')}>
            <Eye size={16} />
            <span>Assignments</span>
          </Button>
        )}
        {event.hasAssignments && event.isParticipant && (event.revealState === 'revealed' || event.revealState === 'completed') ? (
          <LinkButton to={eventDashboardUrl(event, { orgName: organizationName, tab: 'reveal-party' })} variant="primary">
            <Eye size={16} />
            <span>Open Reveal Party</span>
          </LinkButton>
        ) : null}
      </div>

      {event.isParticipant && myQuestionnaireStatus === 'NOT_STARTED' && (
        <Card role="status" style={{ marginBottom: '1rem', background: 'var(--color-ice-50)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
            <p style={{ margin: 0, color: 'var(--color-navy-900)' }}>
              Your gift-preference questionnaire is incomplete. You can complete it any time; it is not required to join or generate matching.
            </p>
            <Button type="button" variant="primary" onClick={() => changeTab('questionnaire')}>Complete questionnaire</Button>
          </div>
        </Card>
      )}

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
          <ProgressTree event={event} questionnaireDone={myQuestionnaireStatus === 'SUBMITTED'} friendshipDone={Boolean(progressSnapshot?.eventId === event.id && progressSnapshot.friendshipComplete)} giftSubmitted={Boolean(event.hasAssignments && progressSnapshot?.eventId === event.id && progressSnapshot.giftSubmitted)} />
          <nav aria-label="Event dashboard sections" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => changeTab(item.id)}
                  aria-label={item.id === 'gift-chat' && unreadChatCount > 0 ? `${item.label}, ${unreadChatCount} unread` : item.label}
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
                  {item.id === 'gift-chat' && unreadChatCount > 0 && <span aria-label={`${unreadChatCount} unread messages`} style={{ marginLeft: 'auto', minWidth: 20, height: 20, padding: '0 6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 999, background: '#dc2626', color: '#fff', fontSize: 11, fontWeight: 800 }}>{unreadChatCount > 99 ? '99+' : unreadChatCount}</span>}
                </button>
              );
            })}
          </nav>
        </Card>

        {/* Main Dashboard Panel */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {chatToast && activeTab !== 'gift-chat' && <div role="status" aria-live="polite" style={{ position: 'fixed', right: '1.25rem', bottom: '1.25rem', zIndex: 50, padding: '0.85rem 1rem', borderRadius: 12, background: 'var(--color-navy-900)', color: '#fff', boxShadow: 'var(--shadow-lg)' }}>You have a new anonymous chat message.</div>}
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
              <Card style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)', marginBottom: '0.2rem' }}>Event Host</div>
                  <HostIdentity displayName={event.hostDisplayName} />
                </div>
              </Card>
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
                    {event.currency || 'INR'} {event.minBudget} – {event.maxBudget}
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
                  {event.canManage && (
                    <Button variant="outline" onClick={() => changeTab('restrictions')}>
                      <ShieldAlert size={16} />
                      <span>Manage Restrictions</span>
                    </Button>
                  )}
                  <Button
                    variant={event.hasAssignments ? 'primary' : 'outline'}
                    onClick={() => changeTab('assignments')}
                  >
                    {matchingGenerating ? <Loader2 size={16} /> : <Gift size={16} />}
                    <span>{event.hasAssignments ? 'View Assignment Status' : event.canManage ? 'Generate Matching' : 'Assignments'}</span>
                  </Button>
                  {event.canManage && event.status === 'open' && !event.hasAssignments && <Button variant="navy" onClick={() => void handleInvite()} disabled={inviteLoading}>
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

          {activeTab === 'participants' && (
            <Card>
              <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', marginBottom: '0.35rem' }}>Participants</h2>
              <p style={{ color: 'var(--color-ink-500)', marginBottom: '0.75rem' }}>
                {event.participantCount} participants{event.hasAssignments ? ' · Roster locked after matching' : ''}
              </p>
              {event.canManage && event.hasAssignments && !participants.some((participant) => participant.isHost) && <div role="note" style={{ padding: '0.8rem 1rem', marginBottom: '0.8rem', borderRadius: 10, background: 'var(--color-ice-50)' }}><HostIdentity displayName={event.hostDisplayName} /><p style={{ margin: '0.4rem 0 0', color: 'var(--color-ink-500)', fontSize: 'var(--text-sm)' }}>Not included in this active draw. The Host can be included through a confirmed replacement draw in Assignments.</p></div>}
              {participantsLoading ? <LoadingState label="Loading participants…" /> : participants.length === 0 ? <p style={{ color: 'var(--color-ink-500)' }}>No participants have joined yet.</p> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {participants.map((participant, index) => <div key={participant.userId ?? `${participant.displayName}-${index}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', padding: '0.75rem', borderBottom: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                      {participant.isHost ? <HostIdentity displayName={participant.displayName} /> : <span>{participant.displayName || 'Event participant'}</span>}
                      {event.canManage && participant.joinedAt && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Joined {new Date(participant.joinedAt).toLocaleDateString()}</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      {event.canManage && <><Badge tone={participant.questionnaireStatus === 'SUBMITTED' ? 'active' : 'gold'}>{participant.questionnaireStatus === 'SUBMITTED' ? 'Questionnaire complete' : 'Questionnaire pending'}</Badge>
                      {participant.userId && !event.hasAssignments && <Button type="button" variant="outline" size="sm" onClick={() => void handleRemoveParticipant(participant.userId ?? '')}>Remove</Button>}</>}
                    </div>
                  </div>)}
                </div>
              )}
            </Card>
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
                                const existing = Object.fromEntries(Object.entries(current.customAnswers).filter(([id]) => id !== question.id));
                                const customAnswers = answer === undefined || answer === '' ? existing : { ...existing, [question.id]: answer };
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
                            <span>If you enable this, your assigned Secret Santa can view your gift preferences after matching. The Host and other participants cannot see your answers.</span>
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

          {activeTab === 'friendship' && event && (
            event.isParticipant
              ? <FriendshipQuestionnairePage key={`${event.id}:${user?.userId ?? 'signed-out'}`} event={event} onProgressUpdated={refreshProgressMilestones} />
              : <Card role="status"><h2>Join this event first</h2><p>Only joined participants can submit private friendship observations.</p></Card>
          )}

          {activeTab === 'settings' && event.canManage && editForm && (
            <Card>
              <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>Event Settings</h2>
                <p style={{ margin: 0, color: 'var(--color-ink-600)', fontSize: 'var(--text-sm)' }}>Participation deadlines use UTC calendar dates and remain valid through the selected date. Saving a new deadline does not reopen a locked event.</p>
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
                  {event.status === 'locked' && !event.hasAssignments && <Button type="button" variant="navy" onClick={() => void handleReopen()} disabled={saving || !editForm.participationDeadline || editForm.participationDeadline < new Date().toISOString().slice(0, 10)}>Reopen Event</Button>}
                  {(event.status === 'draft' || event.status === 'cancelled') && !event.hasAssignments && <Button type="button" variant="outline" onClick={() => void handleDelete()} disabled={saving}>Delete Event</Button>}
                  {event.status === 'open' && !event.hasAssignments && <Button type="button" variant="navy" onClick={() => void handleInvite()} disabled={inviteLoading}>{inviteLoading ? 'Preparing…' : 'Create Invitation'}</Button>}
                </div>
              </form>
            </Card>
          )}

          {activeTab === 'restrictions' && (
            !event.canManage ? (
              <Card>
                <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', marginBottom: '0.5rem' }}>Restrictions</h2>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-700)' }}>
                  Exclusion restrictions are managed privately by the event Host.
                </p>
              </Card>
            ) : restrictionsLoading ? (
              <LoadingState label="Loading restrictions…" />
            ) : (
              <Card>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>Exclusion Restrictions</h2>
                  {(matchingStatus?.generated || event.hasAssignments) && <Badge tone="gold">Locked after matching</Badge>}
                </div>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-500)', marginBottom: '1rem' }}>
                  Prevent specific joined participants from being matched with each other. Self-matches are always blocked.
                </p>
                {!(matchingStatus?.generated || event.hasAssignments) && (
                  participants.filter((item) => item.userId).length < 2 ? (
                    <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-700)', marginBottom: '1rem' }}>
                      At least 2 joined participants are required before adding exclusion restrictions.
                    </p>
                  ) : (
                    <form onSubmit={handleAddRestriction} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginBottom: '1.25rem', padding: '1rem', borderRadius: '12px', background: 'var(--color-ice-50)' }}>
                      <div className="sss-grid-2" style={{ gap: '0.85rem' }}>
                        <div className="sss-field">
                          <label className="sss-label" htmlFor="restriction-giver">Participant</label>
                          <select id="restriction-giver" className="sss-select" value={restrictionGiverId} onChange={(e) => setRestrictionGiverId(e.target.value)} disabled={restrictionsSaving}>
                            {participants.filter((item): item is EventParticipant & { userId: string } => Boolean(item.userId)).map((participant) => (
                              <option key={participant.userId} value={participant.userId}>{participant.displayName || 'Event participant'}</option>
                            ))}
                          </select>
                        </div>
                        <div className="sss-field">
                          <label className="sss-label" htmlFor="restriction-excluded">Cannot be matched with</label>
                          <select id="restriction-excluded" className="sss-select" value={restrictionExcludedId} onChange={(e) => setRestrictionExcludedId(e.target.value)} disabled={restrictionsSaving}>
                            {participants.filter((item): item is EventParticipant & { userId: string } => Boolean(item.userId)).map((participant) => (
                              <option key={participant.userId} value={participant.userId}>{participant.displayName || 'Event participant'}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--text-sm)' }}>
                        <input type="checkbox" checked={restrictionMutual} onChange={(e) => setRestrictionMutual(e.target.checked)} disabled={restrictionsSaving} />
                        <span>Mutual restriction (block both directions)</span>
                      </label>
                      <div>
                        <Button type="submit" variant="navy" disabled={restrictionsSaving || restrictionGiverId === restrictionExcludedId}>
                          {restrictionsSaving ? 'Saving…' : 'Add Restriction'}
                        </Button>
                      </div>
                    </form>
                  )
                )}
                {restrictions.length === 0 ? (
                  <p style={{ color: 'var(--color-ink-500)', fontSize: 'var(--text-sm)' }}>No exclusion restrictions configured yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {restrictions.map((item) => (
                      <div key={`${item.giverUserId}#${item.excludedUserId}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', padding: '0.7rem 0.9rem', borderRadius: '10px', border: '1px solid var(--border-subtle)' }}>
                        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-navy-900)' }}>
                          <strong>{item.giverDisplayName}</strong> cannot give to <strong>{item.excludedDisplayName}</strong>
                        </span>
                        {!(matchingStatus?.generated || event.hasAssignments) && (
                          <Button type="button" variant="outline" size="sm" disabled={restrictionsSaving} onClick={() => void handleRemoveRestriction(item.giverUserId, item.excludedUserId)}>
                            Remove
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )
          )}

          {activeTab === 'assignments' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {event.canManage && (
                matchingLoading ? (
                  <LoadingState label="Loading matching status…" />
                ) : (
                  <Card>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.6rem' }}>
                      <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)' }}>Secret Santa Matching</h2>
                      <Badge tone={matchingStatus?.generated || event.hasAssignments ? 'active' : matchingStatus?.drawInProgress ? 'gold' : 'navy'}>
                        {matchingStatus?.generated || event.hasAssignments ? 'Generated' : matchingStatus?.drawInProgress ? 'In progress' : 'Not generated'}
                      </Badge>
                    </div>
                    <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-500)', marginBottom: '1rem' }}>
                      The Host is included automatically. Other participants join explicitly. Assignments are private; the Host can view only their own.
                    </p>
                    <div className="sss-grid-3" style={{ gap: '0.85rem', marginBottom: '1.25rem' }}>
                      <div style={{ padding: '0.9rem', borderRadius: '12px', background: 'var(--color-ice-50)', textAlign: 'center' }}>
                        <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 800, color: 'var(--color-navy-900)' }}>{matchingStatus?.participantCount ?? event.participantCount}</div>
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Joined Participants (max {matchingStatus?.maxParticipants ?? 200})</div>
                      </div>
                      <div style={{ padding: '0.9rem', borderRadius: '12px', background: 'var(--color-ice-50)', textAlign: 'center' }}>
                        <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 800, color: 'var(--color-navy-900)' }}>{matchingStatus?.exclusionCount ?? 0}</div>
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Restrictions</div>
                      </div>
                      <div style={{ padding: '0.9rem', borderRadius: '12px', background: 'var(--color-ice-50)', textAlign: 'center' }}>
                        <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--color-navy-900)' }}>
                          {matchingStatus?.generatedAt ? new Date(matchingStatus.generatedAt).toLocaleString() : '—'}
                        </div>
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>Generated At</div>
                      </div>
                    </div>
                    {!(matchingStatus?.generated || event.hasAssignments) && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
                        <Button
                          type="button"
                          variant="primary"
                          disabled={matchingGenerating || !(matchingStatus?.canGenerate)}
                          onClick={() => void handleGenerateMatching()}
                        >
                          {matchingGenerating ? <Loader2 size={16} /> : <Gift size={16} />}
                          <span>{matchingGenerating ? 'Generating…' : 'Generate Secret Santa Matches'}</span>
                        </Button>
                        {!matchingStatus?.canGenerate && !matchingStatus?.drawInProgress && (
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>
                            {(matchingStatus?.participantCount ?? 0) < 2
                              ? 'At least 2 joined participants are required.'
                              : `Matching supports up to ${matchingStatus?.maxParticipants ?? 200} participants.`}
                          </span>
                        )}
                      </div>
                    )}
                    {(matchingStatus?.generated || event.hasAssignments) && (
                      <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-pine-600)', fontWeight: 600 }}>
                        Matching is complete. Roster and restriction changes are now locked.
                      </p>
                    )}
                    {matchingStatus?.hostRematchRequired && <div style={{ marginTop: '1rem', padding: '1rem', borderRadius: 12, background: 'var(--color-ice-50)' }}>
                      <p style={{ margin: '0 0 0.75rem', fontSize: 'var(--text-sm)', color: 'var(--color-ink-700)' }}>The Host is not part of the active draw. Including the Host replaces every assignment only after a complete valid replacement draw succeeds. The current draw stays active if matching fails.</p>
                      <Button type="button" variant="primary" disabled={matchingGenerating} onClick={() => void handleHostInclusionRematch()}>
                        {matchingGenerating ? <Loader2 size={16} /> : <Gift size={16} />}
                        <span>{matchingGenerating ? 'Preparing replacement…' : 'Include Host and Replace Draw'}</span>
                      </Button>
                    </div>}
                  </Card>
                )
              )}

              {event.isParticipant ? (
                <Card>
                  <h2 style={{ fontSize: 'var(--text-xl)', color: 'var(--color-navy-900)', marginBottom: '0.5rem' }}>Your Private Assignment</h2>
                  {(event.hasAssignments || matchingStatus?.generated) ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.85rem' }}>
                      <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-700)' }}>
                        Your private assignment is ready.
                      </p>
                      <LinkButton
                        to={eventRevealUrl(event, organizationName)}
                        variant="primary"
                      >
                        <Eye size={16} />
                        <span>View My Assignment Again</span>
                      </LinkButton>
                    </div>
                  ) : event.hasAssignments || matchingStatus?.generated ? (
                    <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-500)' }}>
                      {event.revealState === 'not_started' ? 'Matching is ready. Your assignment is available privately now; Reveal Party is a separate event.' : 'Matching is ready. Open your private assignment.'}
                    </p>
                  ) : (
                    <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-500)' }}>
                      No assignment yet. Once the Host generates matching, your assigned recipient will appear here.
                    </p>
                  )}
                </Card>
              ) : !event.canManage ? (
                <EmptyState title="Join this event first" description="Only explicitly joined participants receive a Secret Santa assignment." />
              ) : null}
            </div>
          )}

          {activeTab === 'gift-chat' && event && (
            <AnonymousChatPage eventId={event.id} orgId={event.orgId} embedded />
          )}

          {activeTab === 'gift-ideas' && event && <GiftIdeasPage event={event} />}

          {activeTab === 'gift-submission' && event && <GiftSubmissionPage event={event} onProgressUpdated={refreshProgressMilestones} />}

          {activeTab === 'reveal-party' && event && (
            event.isParticipant
              ? <RevealPartyRoom
                  key={`${event.id}:${user?.userId ?? 'signed-out'}`}
                  event={event}
                  userId={user?.userId}
                  onRevealStarted={() => updateRevealState('revealed')}
                  onPartyCompleted={() => setEvent((current) => current ? { ...current, revealState: 'completed', status: 'completed' } : current)}
                />
              : <Card role="status"><h2>Join this event first</h2><p>Only event participants can enter the shared Reveal Party room.</p></Card>
          )}

          {activeTab === 'settings' && !event.canManage && (
            <ErrorState message="You do not have permission to manage these event details." />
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
