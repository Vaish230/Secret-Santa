import { Gift, Loader2, Sparkles } from 'lucide-react';
import type { EventAssignmentView, EventSummary, EventRevealState } from '@sss/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiGet } from '../api/client';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { WinterGiftIllustration } from '../components/ui/FestiveIllustrations';
import { ErrorState, LoadingState } from '../components/ui/StateDisplay';
import { PrivateAssignmentCard } from './PrivateAssignmentCard';
import { eventApiPath } from './event-route';
import { revealRequestErrorMessage, revealStateAllowsAssignment, revealViewedStorageKey, validAssignmentForEvent } from './participant-reveal';

const readViewedMarker = (key: string) => {
  try { return window.localStorage.getItem(key) === 'yes'; } catch { return false; }
};
const writeViewedMarker = (key: string) => {
  try { window.localStorage.setItem(key, 'yes'); } catch { /* The participant can still reveal again in this session. */ }
};
const clearViewedMarker = (key: string) => {
  try { window.localStorage.removeItem(key); } catch { /* Storage is only a UI recovery hint. */ }
};

export const ParticipantRevealParty = ({
  event,
  userId,
  onRevealState,
}: {
  event: EventSummary;
  userId: string | undefined;
  onRevealState: (state: EventRevealState | undefined) => void;
}) => {
  const storageKey = userId ? revealViewedStorageKey(event.id, userId) : '';
  const [revealState, setRevealState] = useState<EventRevealState | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [assignment, setAssignment] = useState<EventAssignmentView | null>(null);
  const [assignmentVisible, setAssignmentVisible] = useState(false);
  const [assignmentLoading, setAssignmentLoading] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);
  const assignmentRequestInFlight = useRef(false);
  const statusRequestInFlight = useRef(false);
  const loadAssignmentRef = useRef<(playAnimation: boolean, revalidateState: boolean) => Promise<void>>(async () => undefined);
  const animationTimer = useRef<number | undefined>(undefined);

  const fetchCurrentEvent = useCallback(async (): Promise<EventSummary> => {
    const current = await apiGet<EventSummary>(eventApiPath(event));
    if (current.id !== event.id) throw new Error('The event response did not match the selected event.');
    return current;
  }, [event.id, event.orgId]);

  const refreshState = useCallback(async (recoverViewedAssignment: boolean) => {
    if (!userId || statusRequestInFlight.current) return;
    statusRequestInFlight.current = true;
    setStatusLoading(true);
    try {
      const current = await fetchCurrentEvent();
      if (!mounted.current) return;
      const nextState = current.revealState;
      if (nextState !== 'not_started' && nextState !== 'revealed' && nextState !== 'completed') {
        setRevealState(null);
        onRevealState(undefined);
        setError('Reveal Party status is unavailable. Refresh and try again.');
        return;
      }
      setRevealState(nextState);
      onRevealState(nextState);
      setError(null);
      if (!revealStateAllowsAssignment(nextState)) {
        setAssignment(null);
        setAssignmentVisible(false);
        setAnimating(false);
        clearViewedMarker(storageKey);
        return;
      }
      if (recoverViewedAssignment && readViewedMarker(storageKey) && !assignmentRequestInFlight.current) {
        await loadAssignmentRef.current(false, true);
      }
    } catch {
      if (mounted.current) {
        setRevealState(null);
        onRevealState(undefined);
        setError(revealRequestErrorMessage(new Error('Unable to check Reveal Party status. Network connection failed.')));
      }
    } finally {
      statusRequestInFlight.current = false;
      if (mounted.current) setStatusLoading(false);
    }
  }, [fetchCurrentEvent, onRevealState, storageKey, userId]);

  const loadAssignment = useCallback(async (playAnimation: boolean, revalidateState: boolean) => {
    if (!userId || assignmentRequestInFlight.current) return;
    assignmentRequestInFlight.current = true;
    setAssignmentLoading(true);
    setAssignmentVisible(false);
    setAnimating(false);
    setError(null);
    try {
      let currentState = revealState;
      if (revalidateState) {
        const current = await fetchCurrentEvent();
        if (!mounted.current) return;
        currentState = current.revealState ?? null;
        if (current.id !== event.id || (currentState !== 'not_started' && currentState !== 'revealed' && currentState !== 'completed')) {
          setRevealState(null);
          onRevealState(undefined);
          throw new Error('Reveal Party status is unavailable. Refresh and try again.');
        }
        setRevealState(currentState);
        onRevealState(currentState);
      }
      if (!revealStateAllowsAssignment(currentState ?? undefined)) {
        setAssignment(null);
        setRevealState(currentState);
        throw new Error('The Host has not started Reveal Party yet. Your assignment is still private.');
      }
      const result = await apiGet<EventAssignmentView>(eventApiPath(event, '/assignment/me'));
      if (!mounted.current) return;
      if (!validAssignmentForEvent(result, event.id)) {
        throw new Error('Your assignment is unavailable or does not include a valid recipient name. Please retry.');
      }
      writeViewedMarker(storageKey);
      setAssignment(result);
      const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (playAnimation && !reducedMotion) {
        setAnimating(true);
        animationTimer.current = window.setTimeout(() => {
          if (!mounted.current) return;
          setAnimating(false);
          setAssignmentVisible(true);
        }, 1050);
      } else {
        setAssignmentVisible(true);
      }
    } catch (loadError) {
      if (mounted.current) {
        setAssignment(null);
        setAssignmentVisible(false);
        setError(revealRequestErrorMessage(loadError));
      }
    } finally {
      assignmentRequestInFlight.current = false;
      if (mounted.current) setAssignmentLoading(false);
    }
  }, [event.id, event.orgId, fetchCurrentEvent, onRevealState, revealState, storageKey, userId]);

  loadAssignmentRef.current = loadAssignment;

  useEffect(() => {
    mounted.current = true;
    void refreshState(true);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshState(false);
    };
    const timer = window.setInterval(() => void refreshState(false), 15_000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      if (animationTimer.current !== undefined) window.clearTimeout(animationTimer.current);
    };
  }, [refreshState]);

  useEffect(() => {
    if (mounted.current) void refreshState(false);
  }, [event.revealState, refreshState]);

  if (!userId) return <ErrorState message="Sign in to reveal your own assignment." />;
  if (statusLoading && revealState === null) return <LoadingState label="Checking Reveal Party status…" />;

  return (
    <div className="sss-reveal-party">
      <style>{`
        @keyframes sss-gift-reveal { 0% { transform: translateY(8px) scale(.92) rotate(-2deg); opacity: .55; } 65% { transform: translateY(-3px) scale(1.03) rotate(1deg); opacity: 1; } 100% { transform: translateY(0) scale(1) rotate(0); opacity: 1; } }
        .sss-reveal-result { animation: sss-gift-reveal 650ms cubic-bezier(.2,.75,.25,1) both; }
        .sss-reveal-layout { display:grid; grid-template-columns:minmax(0, 210px) minmax(0, 1fr); gap:clamp(1rem, 4vw, 2.25rem); align-items:center; }
        @media(max-width:620px) { .sss-reveal-layout { grid-template-columns:minmax(0, 1fr); } }
        @media (prefers-reduced-motion: reduce) { .sss-reveal-result { animation: none; } }
      `}</style>
      {revealState === 'not_started' && (
        <Card dark style={{ overflow: 'hidden', padding: 'clamp(1.25rem, 5vw, 2.5rem)', background: 'linear-gradient(140deg, #123b35 0%, #12304b 58%, #641e2b 100%)' }}>
          <div className="sss-reveal-layout">
            <WinterGiftIllustration style={{ width: '100%', height: 'auto' }} />
            <div>
              <div aria-hidden="true" style={{ color: '#ffe6a6', fontSize: '1.25rem', letterSpacing: '.45rem', marginBottom: '.5rem' }}>✦ ❄ ✦</div>
              <Badge tone="gold">A little holiday anticipation</Badge>
              <h2 style={{ margin: '.8rem 0 .45rem', color: '#fff', fontSize: 'clamp(1.5rem, 4vw, 2.15rem)' }}>Your surprise is waiting</h2>
              <p style={{ margin: 0, maxWidth: 580, color: 'var(--color-ice-200)', lineHeight: 1.65 }}>The Host hasn’t started Reveal Party yet. Your assignment will stay private until the celebration begins.</p>
            </div>
          </div>
          {error && <p role="alert" style={{ color: '#ffe6a6', marginBottom: 0 }}>{error}</p>}
        </Card>
      )}

      {(revealState === 'revealed' || revealState === 'completed') && (
        <div style={{ display: 'grid', gap: '1rem' }}>
          {assignmentVisible && assignment ? (
            <PrivateAssignmentCard
              assignment={assignment}
              className="sss-reveal-result"
              action={<Button type="button" variant="outline" style={{ marginTop: '1.25rem' }} disabled={assignmentLoading} onClick={() => void loadAssignment(false, true)}>
                {assignmentLoading ? <Loader2 size={16} /> : <Gift size={16} />}
                <span>{assignmentLoading ? 'Checking your assignment…' : 'View My Assignment Again'}</span>
              </Button>}
            />
          ) : (
            <Card dark className={animating ? 'sss-reveal-result' : undefined} style={{ overflow: 'hidden', padding: 'clamp(1.25rem, 5vw, 2.5rem)', background: 'linear-gradient(145deg, #153e37 0%, #102d45 56%, #692533 100%)' }}>
              <div className="sss-reveal-layout">
                <WinterGiftIllustration style={{ width: '100%', height: 'auto' }} />
                <div>
                  <div aria-hidden="true" style={{ color: '#ffe6a6', marginBottom: '.5rem' }}><Sparkles size={24} /></div>
                  <Badge tone="gold">The moment is here</Badge>
                  <h2 style={{ margin: '.8rem 0 .45rem', color: '#fff', fontSize: 'clamp(1.5rem, 4vw, 2.15rem)' }}>Your Secret Santa awaits</h2>
                  <p style={{ margin: '0 0 1rem', maxWidth: 580, color: 'var(--color-ice-200)', lineHeight: 1.65 }}>When you’re ready, unwrap your private assignment. Only you can see who you’re gifting to.</p>
                  <Button type="button" variant="primary" disabled={assignmentLoading || animating} onClick={() => void loadAssignment(true, true)}>
                    {assignmentLoading ? <Loader2 size={16} /> : <Gift size={16} />}
                    <span>{assignmentLoading ? 'Getting your private assignment…' : animating ? 'Unwrapping your surprise…' : 'Reveal My Secret Santa'}</span>
                  </Button>
                </div>
              </div>
              {error && <p role="alert" style={{ color: '#ffe6a6', marginBottom: 0 }}>{error}</p>}
            </Card>
          )}
        </div>
      )}
      {revealState === null && !statusLoading && (
        <Card role="alert"><p>{error ?? 'Reveal Party status is unavailable.'}</p><Button type="button" variant="outline" onClick={() => void refreshState(true)}>Retry</Button></Card>
      )}
      {revealState !== null && error && !assignmentVisible && revealState !== 'not_started' && (
        <Card role="alert"><p>{error}</p><Button type="button" variant="outline" disabled={assignmentLoading} onClick={() => void loadAssignment(false, true)}>Retry assignment request</Button></Card>
      )}
    </div>
  );
};
