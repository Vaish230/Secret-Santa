import { Ban, BookOpen, Gift, Heart, Palette, Pencil, type LucideIcon } from 'lucide-react';
import type { EventQuestionnaireAnswers, QuestionnaireCustomQuestion } from '@sss/shared';
import { Badge, Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { formatCustomAnswer, giftProfileSections } from './questionnaire-profile';

const SECTION_ICONS: Record<string, LucideIcon> = {
  Interests: Heart, 'Preferred gifts': Gift, 'Favourite colours': Palette, Hobbies: BookOpen,
  'Things to avoid': Ban, 'Avoidance details': Ban, 'Additional information': BookOpen,
};

export const GiftProfileView = ({
  answers,
  questions,
  onEdit,
  viewAsRecipient = false,
}: {
  answers: EventQuestionnaireAnswers;
  questions: QuestionnaireCustomQuestion[];
  onEdit?: () => void;
  viewAsRecipient?: boolean;
}) => {
  const sections = giftProfileSections(answers);
  const questionById = new Map(questions.map((question) => [question.id, question]));
  const customAnswers = Object.entries(answers.customAnswers)
    .filter(([, answer]) => answer !== '' && (!Array.isArray(answer) || answer.length > 0))
    .map(([id, answer]) => ({ id, label: questionById.get(id)?.prompt ?? 'Earlier custom answer', value: formatCustomAnswer(answer) }));
  const legacyEntries = Object.entries(answers.legacyAnswers ?? {}).flatMap(([key, value]) => {
    if (key === 'budgetPreference') return [];
    if (key === 'customAnswers' && value && typeof value === 'object') {
      return Object.entries(value).map(([id, answer]) => ({ label: questionById.get(id)?.prompt ?? 'Earlier custom answer', value: String(answer) }));
    }
    return typeof value === 'string' && value.trim() ? [{ label: key.replace(/([A-Z])/g, ' $1').replace(/^./, (char) => char.toUpperCase()), value }] : [];
  });

  return (
    <Card className="sss-gift-profile">
      <header className="sss-gift-profile-header">
        <div>
          <div className="sss-gift-profile-title"><h2>{viewAsRecipient ? 'Recipient Gift Preferences' : 'Your Gift Profile'}</h2><Badge tone="active">{viewAsRecipient ? 'Shared' : 'Saved'}</Badge></div>
          <p>{viewAsRecipient ? 'These gift preferences were shared by your recipient.' : 'Your preferences are private to you. The Host can see completion status only.'}</p>
        </div>
        {!viewAsRecipient && onEdit && <Button type="button" variant="outline" onClick={onEdit}><Pencil size={16} /> Edit My Preferences</Button>}
      </header>

      <div className="sss-gift-profile-grid">
        {sections.map((section) => {
          const Icon = SECTION_ICONS[section.title] ?? Heart;
          return <section className="sss-gift-profile-section" key={section.title}>
            <h3><Icon size={17} aria-hidden="true" />{section.title}</h3>
            {section.title === 'Additional information' || section.title === 'Avoidance details'
              ? <p className="sss-gift-profile-prose">{section.values[0]}</p>
              : <ul className="sss-gift-profile-tags">{section.values.map((value) => <li key={value}>{value}</li>)}</ul>}
          </section>;
        })}
        {customAnswers.map((answer) => <section className="sss-gift-profile-section" key={answer.id}>
          <h3><BookOpen size={17} aria-hidden="true" />{answer.label}</h3>
          <p className="sss-gift-profile-prose">{answer.value}</p>
        </section>)}
      </div>

      {legacyEntries.length > 0 && <details className="sss-questionnaire-legacy sss-gift-profile-legacy">
        <summary>Earlier answers kept from the previous questionnaire</summary>
        <dl>{legacyEntries.map((entry, index) => <div key={`${entry.label}-${index}`}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>)}</dl>
      </details>}
      {!viewAsRecipient && answers.consentToShareGiftPreferences && <p className="sss-gift-profile-consent">You opted in to sharing permitted gift preferences if that feature becomes available.</p>}
    </Card>
  );
};
