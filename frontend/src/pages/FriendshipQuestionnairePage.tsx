import { CheckCircle2, Loader2, Save, ShieldCheck } from 'lucide-react';
import type { FriendshipObservationAnswers, FriendshipQuestionnaireView, FriendshipObservationResponse, EventSummary } from '@sss/shared';
import { FRIENDSHIP_QUESTION_DEFINITIONS } from '@sss/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiPut } from '../api/client';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { TextAreaField } from '../components/ui/Input';
import { ErrorState, LoadingState } from '../components/ui/StateDisplay';
import { eventApiPath } from './event-route';

const emptyAnswers: FriendshipObservationAnswers = { funnyHabit: '', memorableMoment: '', insideJoke: '', groupAssociation: '' };

export const FriendshipQuestionnairePage = ({ event, onProgressUpdated }: { event: EventSummary; onProgressUpdated?: () => void }) => {
  const [view, setView] = useState<FriendshipQuestionnaireView | null>(null);
  const [drafts, setDrafts] = useState<Record<string, FriendshipObservationAnswers>>({});
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [savingSubjectConsent, setSavingSubjectConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await apiGet<FriendshipQuestionnaireView>(eventApiPath(event, '/friendship-questionnaire'));
      setView(result);
      setDrafts(Object.fromEntries(result.responses.map((response) => [response.targetToken, { ...emptyAnswers, ...response.answers }])));
      setConsents(Object.fromEntries(result.responses.map((response) => [response.targetToken, response.consentToUseAsClue])));
      setEditing(Object.fromEntries(result.targets.map((target) => [target.targetToken, !result.responses.some((response) => response.targetToken === target.targetToken)])));
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load your friendship questionnaire.');
    } finally {
      setLoading(false);
    }
  }, [event]);

  useEffect(() => { void load(); }, [load]);

  const updateSubjectConsent = async (consentToBeDescribed: boolean) => {
    setSavingSubjectConsent(true);
    setError(null);
    try {
      const result = await apiPut<FriendshipQuestionnaireView>(eventApiPath(event, '/friendship-questionnaire/consent'), { consentToBeDescribed });
      setView(result);
      setError(null);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save your Reveal Party consent.');
    } finally {
      setSavingSubjectConsent(false);
    }
  };

  const saveResponse = async (targetToken: string) => {
    setSaving(targetToken);
    setError(null);
    try {
      const result = await apiPut<FriendshipQuestionnaireView>(eventApiPath(event, '/friendship-questionnaire/responses'), {
        targetToken,
        expectedUpdatedAt: view?.responses.find((item) => item.targetToken === targetToken)?.updatedAt ?? null,
        answers: drafts[targetToken] ?? emptyAnswers,
        consentToUseAsClue: consents[targetToken] ?? false,
      });
      setView(result);
      setEditing((current) => ({ ...current, [targetToken]: false }));
      onProgressUpdated?.();
      setError(null);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save this response.');
    } finally {
      setSaving(null);
    }
  };

  if (loading && !view) return <LoadingState label="Loading friendship questionnaire…" />;
  if (!view) return <ErrorState message={error ?? 'Friendship questionnaire unavailable.'} />;

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <Card dark style={{ background: 'linear-gradient(135deg, #153e37 0%, #12304b 62%, #641e2b 100%)' }}>
        <h2 style={{ color: '#fff', margin: '0 0 .45rem', display: 'flex', alignItems: 'center', gap: '.5rem' }}><ShieldCheck size={20} /> Friendship clues</h2>
        <p style={{ color: 'var(--color-ice-200)', margin: 0, lineHeight: 1.55 }}>
          Share light-hearted observations about friends in this event. Your raw answers stay private. A clue can be used only when you consent to that response and the person described separately consents to being described.
        </p>
      </Card>

      <Card>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: '.65rem', color: 'var(--color-navy-900)' }}>
          <input type="checkbox" checked={view.consentToBeDescribed} disabled={!view.canEdit || savingSubjectConsent}
            onChange={(eventChange) => void updateSubjectConsent(eventChange.target.checked)} />
          <span><strong>Allow consented friendship observations about me to become Reveal Party clues.</strong><br />You can withdraw this permission before the event deadline or before Reveal Party starts.</span>
        </label>
      </Card>

      {view.targets.length === 0 ? <Card><p style={{ margin: 0 }}>There are no other joined participants to write about yet.</p></Card> : view.targets.map((target) => {
        const answers = drafts[target.targetToken] ?? emptyAnswers;
        const response = view.responses.find((item: FriendshipObservationResponse) => item.targetToken === target.targetToken);
        const isEditing = editing[target.targetToken] ?? !response;
        return <Card key={target.targetToken}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.8rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: '0 0 .3rem', color: 'var(--color-navy-900)' }}>About {target.displayName}</h3>
              <p style={{ margin: 0, color: 'var(--color-ink-500)', fontSize: 'var(--text-sm)' }}>Skip any question you cannot answer. Keep responses kind, light-hearted and safe to share aloud.</p>
            </div>
            {response?.updatedAt && <span style={{ color: 'var(--color-ink-500)', fontSize: 'var(--text-xs)' }}>Saved {new Date(response.updatedAt).toLocaleString()}</span>}
          </div>
          {isEditing ? <div style={{ display: 'grid', gap: '.75rem', marginTop: '1rem' }}>
            {FRIENDSHIP_QUESTION_DEFINITIONS.map((question) => <TextAreaField key={question.id} id={`${target.targetToken}-${question.id}`} label={question.prompt} rows={2} maxLength={question.maxLength}
              value={answers[question.id] ?? ''} disabled={!view.canEdit || saving === target.targetToken}
              onChange={(change) => setDrafts((current) => ({ ...current, [target.targetToken]: { ...(current[target.targetToken] ?? emptyAnswers), [question.id]: change.target.value } }))} />)}
          </div> : <div aria-label="Saved friendship responses" style={{ display: 'grid', gap: '.6rem', marginTop: '1rem' }}>
            {FRIENDSHIP_QUESTION_DEFINITIONS.map((question) => <div key={question.id}><strong>{question.prompt}</strong><p style={{ margin: '.2rem 0', whiteSpace: 'pre-wrap' }}>{answers[question.id] || 'No response'}</p></div>)}
            <p><strong>Your consent:</strong> {consents[target.targetToken] ? 'Allow these observations to be used as a clue.' : 'Do not use these observations as a clue.'}</p>
          </div>}
          {isEditing && <label style={{ display: 'flex', alignItems: 'flex-start', gap: '.6rem', marginTop: '.9rem', fontSize: 'var(--text-sm)' }}>
            <input type="checkbox" checked={consents[target.targetToken] ?? false} disabled={!view.canEdit || saving === target.targetToken}
              onChange={(change) => setConsents((current) => ({ ...current, [target.targetToken]: change.target.checked }))} />
            <span>I consent to these observations being transformed into clues if this person also consents. I understand my name and raw answers will not be shown with the clues.</span>
          </label>}
          {isEditing ? <Button type="button" variant="primary" disabled={!view.canEdit || saving === target.targetToken} onClick={() => void saveResponse(target.targetToken)} style={{ marginTop: '.8rem' }}>
            {saving === target.targetToken ? <Loader2 size={16} /> : response ? <CheckCircle2 size={16} /> : <Save size={16} />}
            <span>{saving === target.targetToken ? 'Saving…' : response ? 'Save response' : 'Save response'}</span>
          </Button> : <Button type="button" variant="outline" disabled={!view.canEdit} onClick={() => setEditing((current) => ({ ...current, [target.targetToken]: true }))} style={{ marginTop: '.8rem' }}>Edit Responses</Button>}
        </Card>;
      })}
      {!view.canEdit && <Card role="status"><p style={{ margin: 0 }}>Questionnaire editing is locked because the event deadline passed or Reveal Party started. Existing answers remain private.</p></Card>}
      {error && <Card role="alert"><p>{error}</p><Button type="button" variant="outline" onClick={() => void load()}>Refresh friendship questionnaire</Button></Card>}
    </div>
  );
};
