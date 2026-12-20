import { CheckCircle2, Eye, Gift, Loader2, RefreshCw, Send, Sparkles, Trophy, UserRound } from 'lucide-react';
import type { RevealPartyRoomView, RevealPartyRoundView, EventSummary } from '@sss/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiGet, apiPost } from '../api/client';
import { Button } from '../components/ui/Button';
import { Badge, Card } from '../components/ui/Card';
import { TextAreaField } from '../components/ui/Input';
import { ErrorState, LoadingState } from '../components/ui/StateDisplay';
import { eventApiPath } from './event-route';

const GiftSubmissionPreview = ({ event, roundNumber }: { event?: EventSummary; roundNumber: number }) => {
  const [submission, setSubmission] = useState<{ imageUrl: string | null; description: string } | null>(null);
  useEffect(() => {
    if (!event) return;
    let active = true;
    const load = () => apiGet<{ imageUrl: string | null; description: string }>(eventApiPath(event, `/gift-submission/rounds/${roundNumber}`))
      .then((value) => { if (active) setSubmission(value); })
      .catch(() => { if (active) setSubmission(null); });
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [event?.id, event?.orgId, roundNumber]);
  if (!submission) return null;
  return <div style={{ display: 'grid', gap: '.6rem', margin: '.8rem 0' }}>
    {submission.imageUrl && <img src={submission.imageUrl} alt="Gift submitted anonymously" style={{ width: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 12, background: 'rgba(255,255,255,.08)' }} />}
    {submission.description && <p style={{ color: 'var(--color-ice-100)', margin: 0 }}>{submission.description}</p>}
  </div>;
};

const stateLabel: Record<RevealPartyRoomView['state'], string> = {
  not_started: 'Not started', waiting: 'Waiting for the next gift', guessing: 'Guessing is open', closing: 'Closing guesses',
  results: 'Guesses are in', revealing: 'Preparing the reveal', giver_revealed: 'Giver revealed', completed: 'Party complete',
};

const Leaderboard = ({ room }: { room: RevealPartyRoomView }) => (
  <Card>
    <h3 style={{ display: 'flex', alignItems: 'center', gap: '.5rem', margin: '0 0 .75rem', color: 'var(--color-navy-900)' }}><Trophy size={18} /> Party leaderboard</h3>
    {room.leaderboard.length === 0 ? <p style={{ margin: 0, color: 'var(--color-ink-500)' }}>No points have been awarded yet.</p> : (
      <ol style={{ margin: 0, paddingLeft: '1.5rem', display: 'grid', gap: '.45rem' }}>
        {room.leaderboard.map((entry, index) => <li key={`${entry.displayName}-${index}`} style={{ paddingLeft: '.25rem' }}>
          <span style={{ color: 'var(--color-navy-900)', fontWeight: 650 }}>{entry.displayName}</span>
          <span style={{ color: 'var(--color-ink-500)' }}> · {entry.score} {entry.score === 1 ? 'point' : 'points'}</span>
        </li>)}
      </ol>
    )}
  </Card>
);

export const RevealedRound = ({ round }: { round: RevealPartyRoundView }) => (
  <Card>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '.5rem' }}>
      <h3 style={{ margin: 0, color: 'var(--color-navy-900)' }}>Gift {round.roundNumber}: {round.recipientName}</h3>
      <Badge tone="active">Giver: {round.giverName}</Badge>
    </div>
    {round.guesses && round.guesses.length > 0 && <div style={{ display: 'grid', gap: '.4rem', marginTop: '.85rem' }}>
      {round.guesses.map((guess, index) => <div key={`${guess.guesserName}-${index}`} style={{ display: 'flex', alignItems: 'center', gap: '.5rem', flexWrap: 'wrap', fontSize: 'var(--text-sm)' }}>
        {guess.correct ? <CheckCircle2 size={16} color="var(--color-pine-600)" /> : <UserRound size={15} color="var(--color-ink-500)" />}
        <span><strong>{guess.guesserName}</strong> guessed {guess.guessedName}</span>
        <span style={{ color: 'var(--color-pine-600)', fontWeight: 700 }}>{guess.pointsAwarded ? '+1 point' : '0 points'}</span>
      </div>)}
    </div>}
  </Card>
);

export const RoundCard = ({ round, event }: { round: RevealPartyRoundView; event?: EventSummary }) => (
  <Card dark style={{ padding: 'clamp(1rem, 4vw, 1.75rem)', background: 'linear-gradient(145deg, #153e37 0%, #102d45 58%, #692533 100%)' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '.5rem' }}>
      <Badge tone="gold">Gift {round.roundNumber} of {round.totalRounds}</Badge>
      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ice-200)' }}>{round.guessCount} of {round.eligibleGuessCount} guesses submitted</span>
    </div>
    <h2 style={{ color: '#fff', fontSize: 'clamp(1.45rem, 4vw, 2.15rem)', margin: '.9rem 0 .45rem' }}>{round.recipientName}'s gift</h2>
    <GiftSubmissionPreview event={event} roundNumber={round.roundNumber} />
    <p style={{ color: '#fff', fontSize: 'var(--text-lg)', fontWeight: 700, margin: '0 0 .8rem' }}>Who gave this gift to {round.recipientName}?</p>
    {round.giftDescription ? <p style={{ color: 'var(--color-ice-200)', lineHeight: 1.6, margin: '0 0 1rem' }}>{round.giftDescription}</p> : <p style={{ color: 'var(--color-ice-200)', fontStyle: 'italic', margin: '0 0 1rem' }}>No gift description was added for this round.</p>}
    <div style={{ borderTop: '1px solid rgba(255,255,255,.2)', paddingTop: '.8rem' }}>
      <h3 style={{ display: 'flex', alignItems: 'center', gap: '.45rem', color: '#ffe6a6', margin: '0 0 .45rem', fontSize: 'var(--text-sm)' }}><Sparkles size={15} /> Clues</h3>
      {round.clues.length ? <ol style={{ color: 'var(--color-ice-100)', paddingLeft: '1.25rem', margin: 0, display: 'grid', gap: '.35rem' }}>
        {round.clues.map((clue, index) => <li key={index}>{clue}</li>)}
      </ol> : <p style={{ color: 'var(--color-ice-200)', margin: 0, fontStyle: 'italic' }}>No eligible friendship clues are available for this gift.</p>}
    </div>
  </Card>
);

export const RevealPartyRoom = ({
  event,
  userId,
  onRevealStarted,
  onPartyCompleted,
}: {
  event: EventSummary;
  userId: string | undefined;
  onRevealStarted: () => void;
  onPartyCompleted: () => void;
}) => {
  const [room, setRoom] = useState<RevealPartyRoomView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState('');
  const [giftDescription, setGiftDescription] = useState('');
  const pollingInFlight = useRef(false);
  const mutationInFlight = useRef(false);
  const requestVersion = useRef(0);
  const mounted = useRef(false);

  const loadRoom = useCallback(async (force = false) => {
    if (!userId || (pollingInFlight.current && !force) || (mutationInFlight.current && !force)) return;
    pollingInFlight.current = true;
    const version = ++requestVersion.current;
    try {
      const current = await apiGet<RevealPartyRoomView>(eventApiPath(event, '/reveal-party'));
      if (!mounted.current || version !== requestVersion.current || current.eventId !== event.id) return;
      setRoom(current);
      setError(null);
    } catch {
      if (mounted.current && version === requestVersion.current) setError('The party room could not be refreshed. Check your connection and retry.');
    } finally {
      pollingInFlight.current = false;
      if (mounted.current && version === requestVersion.current) setLoading(false);
    }
  }, [event.id, event.orgId, userId]);

  useEffect(() => {
    mounted.current = true;
    void loadRoom(true);
    const timer = window.setInterval(() => void loadRoom(), 5000);
    return () => {
      mounted.current = false;
      requestVersion.current += 1;
      window.clearInterval(timer);
    };
  }, [loadRoom]);

  useEffect(() => {
    setSelectedOptionId(room?.currentRound?.myGuessOptionId ?? '');
  }, [room?.currentRound?.roundNumber, room?.currentRound?.myGuessOptionId]);

  const perform = async (path: string, payload: unknown = {}, revealStarted = false, completed = false) => {
    if (!room || mutationInFlight.current) return;
    mutationInFlight.current = true;
    setBusy(true);
    setError(null);
    requestVersion.current += 1;
    try {
      const result = await apiPost<RevealPartyRoomView | { submitted: true }>(eventApiPath(event, path), payload);
      if (!mounted.current) return;
      if ('state' in result && result.eventId === event.id) setRoom(result);
      if (revealStarted) onRevealStarted();
      if (completed) onPartyCompleted();
      setGiftDescription('');
    } catch (actionError) {
      if (mounted.current) setError(actionError instanceof Error ? actionError.message : 'The party action could not be completed.');
    } finally {
      mutationInFlight.current = false;
      if (mounted.current) {
        setBusy(false);
        void loadRoom(true);
      }
    }
  };

  if (!userId) return <ErrorState message="Sign in with an event participant account to join Reveal Party." />;
  if (loading && !room) return <LoadingState label="Joining the Reveal Party room…" />;
  if (!room) return <Card role="alert"><p>{error ?? 'The Reveal Party room is unavailable.'}</p><Button type="button" variant="outline" onClick={() => void loadRoom(true)}><RefreshCw size={15} /> Retry</Button></Card>;

  const round = room.currentRound;
  const isHost = room.isHost;
  const canStartNext = room.state === 'waiting' || room.state === 'giver_revealed';
  const history = room.revealedRounds.filter((item) => item.roundNumber !== round?.roundNumber);

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <Card dark style={{ padding: 'clamp(1rem, 4vw, 1.75rem)', background: 'linear-gradient(135deg, #153e37 0%, #12304b 62%, #641e2b 100%)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.7rem', flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: '0 0 .35rem', color: '#fff', fontSize: 'clamp(1.4rem, 4vw, 2rem)' }}>🎁 Reveal Party</h2>
            <p style={{ margin: 0, color: 'var(--color-ice-200)' }}>{event.name}</p>
          </div>
          <Badge tone={room.state === 'completed' ? 'active' : room.state === 'guessing' ? 'gold' : 'navy'}>{stateLabel[room.state]}</Badge>
        </div>
      </Card>

      {room.state === 'not_started' && <Card>
        <h3 style={{ color: 'var(--color-navy-900)', marginTop: 0 }}>The room is ready</h3>
        <p style={{ color: 'var(--color-ink-700)' }}>When the Host starts Reveal Party, gifts will be presented one round at a time. The actual giver stays hidden until the Host reveals each round.</p>
        {isHost ? <Button type="button" variant="primary" disabled={busy || !event.hasAssignments} onClick={() => void perform('/reveal-party/start', {}, true)}>
          {busy ? <Loader2 size={16} /> : <Gift size={16} />}<span>{event.hasAssignments ? 'Start Reveal Party' : 'Generate Secret Santa matches first'}</span>
        </Button> : <p role="status" style={{ marginBottom: 0 }}>Waiting for the Host to start the party.</p>}
      </Card>}

      {room.state === 'waiting' && <Card>
        <h3 style={{ color: 'var(--color-navy-900)', marginTop: 0 }}>Ready for the first gift</h3>
        <p>The Host will start the first gift round. You’ll be able to guess who gave each gift.</p>
        {isHost && canStartNext && <RoundSetup disabled={busy} giftDescription={giftDescription} onDescription={setGiftDescription} onStart={() => void perform('/reveal-party/rounds/next', { ...(giftDescription.trim() ? { giftDescription: giftDescription.trim() } : {}) })} />}
      </Card>}

      {round && ['guessing', 'closing', 'results', 'revealing', 'giver_revealed'].includes(room.state) && <RoundCard round={round} event={event} />}

      {room.state === 'guessing' && round && <Card>
        {isHost && <p role="status" style={{ marginTop: 0, color: 'var(--color-ink-600)' }}>
          Guess progress: {round.guessCount} / {round.eligibleGuessCount}{round.everyoneSubmitted ? ' · Everyone has guessed' : ''}
        </p>}
        {round.canGuess === false && <p role="status">This is your gift, so you sit out this guessing round.</p>}
        {round.recipientName === '' ? <p role="alert">This round is missing its recipient name. Ask the Host to retry after participant profiles are updated.</p> : null}
        {round.canGuess !== false && round.guessOptions?.length ? <fieldset style={{ border: 0, padding: 0, margin: '0 0 1rem' }}>
          <legend style={{ fontWeight: 700, color: 'var(--color-navy-900)', marginBottom: '.6rem' }}>Who do you think gave this gift?</legend>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: '.5rem' }}>
            {round.guessOptions.map((option) => <label key={option.optionId} style={{ display: 'flex', gap: '.55rem', alignItems: 'center', border: '1px solid var(--color-ice-300)', borderRadius: 10, padding: '.7rem', cursor: 'pointer' }}>
              <input type="radio" name="reveal-party-guess" value={option.optionId} checked={selectedOptionId === option.optionId} onChange={() => setSelectedOptionId(option.optionId)} />
              <span>{option.displayName}</span>
            </label>)}
          </div>
        </fieldset> : round.canGuess === false ? null : <p role="status">There are no eligible guess options for this round.</p>}
        {round.canGuess !== false && round.recipientName !== '' && <Button type="button" variant="primary" disabled={busy || !selectedOptionId} onClick={() => void perform('/reveal-party/guess', { optionId: selectedOptionId })}>
          {busy ? <Loader2 size={16} /> : <Send size={16} />}<span>{round.myGuessOptionId ? 'Update my guess' : 'Submit my guess'}</span>
        </Button>}
        {round.myGuessOptionId && <p role="status" style={{ color: 'var(--color-pine-600)', marginBottom: 0 }}>Your guess is saved. You can change it while guessing remains open.</p>}
        {isHost && <div style={{ marginTop: '1rem' }}><Button type="button" variant="outline" disabled={busy} onClick={() => void perform('/reveal-party/rounds/close')}><CheckCircle2 size={16} /> Close guessing</Button></div>}
      </Card>}

      {room.state === 'closing' && <Card role="status"><p>Guessing is closed. The Host is preparing the results.</p>{isHost && <Button type="button" variant="outline" disabled={busy} onClick={() => void perform('/reveal-party/rounds/close')}>Finish closing round</Button>}</Card>}

      {room.state === 'results' && round && <Card>
        <h3 style={{ color: 'var(--color-navy-900)', marginTop: 0 }}>Guesses are in</h3>
        <p style={{ color: 'var(--color-ink-700)' }}>Submitted guesses are now visible. Correctness and points appear after the Host reveals the giver.</p>
        {round.guesses?.length ? <ul style={{ paddingLeft: '1.25rem', display: 'grid', gap: '.4rem' }}>{round.guesses.map((guess, index) => <li key={`${guess.guesserName}-${index}`}><strong>{guess.guesserName}</strong> guessed {guess.guessedName}</li>)}</ul> : <p>No one submitted a guess for this round.</p>}
        {isHost && <Button type="button" variant="primary" disabled={busy} onClick={() => void perform('/reveal-party/rounds/reveal')}>
          {busy ? <Loader2 size={16} /> : <Eye size={16} />}<span>Reveal Giver and Scores</span>
        </Button>}
      </Card>}

      {room.state === 'revealing' && <Card role="status"><p>The Host is revealing the giver and final round points.</p>{isHost && <Button type="button" variant="outline" disabled={busy} onClick={() => void perform('/reveal-party/rounds/reveal')}>Finish reveal</Button>}</Card>}

      {room.state === 'giver_revealed' && round && <>
        <RevealedRound round={round} />
        {room.leaderboard.length > 0 && <Leaderboard room={room} />}
        {isHost && canStartNext && (round.roundNumber < round.totalRounds ? (
          <Card><h3 style={{ color: 'var(--color-navy-900)', marginTop: 0 }}>Ready for the next gift?</h3>
            <RoundSetup disabled={busy} giftDescription={giftDescription} onDescription={setGiftDescription} onStart={() => void perform('/reveal-party/rounds/next', { ...(giftDescription.trim() ? { giftDescription: giftDescription.trim() } : {}) })} />
          </Card>
        ) : <Card><p>All gifts have been revealed. The Host can finish the party.</p><Button type="button" variant="primary" disabled={busy} onClick={() => void perform('/reveal-party/complete', {}, false, true)}><CheckCircle2 size={16} /> End Reveal Party</Button></Card>)}
      </>}

      {room.state === 'completed' && <Card><h3 style={{ color: 'var(--color-pine-600)', marginTop: 0 }}>Reveal Party complete</h3><p>All gift rounds and results are saved. Your private assignment and anonymous chat remain available.</p></Card>}
      {history.length > 0 && <section aria-label="Revealed gift rounds" style={{ display: 'grid', gap: '.75rem' }}><h3 style={{ margin: '.4rem 0 0', color: 'var(--color-navy-900)' }}>Revealed rounds</h3>{history.map((item) => <RevealedRound key={item.roundNumber} round={item} />)}</section>}
      {room.state === 'completed' && room.leaderboard.length > 0 && <Leaderboard room={room} />}
      {error && <Card role="alert"><p>{error}</p><Button type="button" variant="outline" onClick={() => void loadRoom(true)}><RefreshCw size={15} /> Refresh room</Button></Card>}
      {loading && <p role="status" style={{ color: 'var(--color-ink-500)', fontSize: 'var(--text-xs)' }}>Syncing with the shared room…</p>}
    </div>
  );
};

const RoundSetup = ({ disabled, giftDescription, onDescription, onStart }: {
  disabled: boolean;
  giftDescription: string;
  onDescription: (value: string) => void;
  onStart: () => void;
}) => (
  <div style={{ display: 'grid', gap: '.75rem' }}>
    <TextAreaField id="party-gift-description" label="Gift information (optional)" rows={2} maxLength={500} value={giftDescription} onChange={(event) => onDescription(event.target.value)} placeholder="Add only details you know about this gift." />
    <p style={{ margin: 0, color: 'var(--color-ink-500)', fontSize: 'var(--text-sm)' }}>Consented friendship responses will provide clues automatically. No eligible clues will be shown if participants have not shared them.</p>
    <Button type="button" variant="primary" disabled={disabled} onClick={onStart}>{disabled ? <Loader2 size={16} /> : <Gift size={16} />}<span>Start next gift round</span></Button>
  </div>
);
