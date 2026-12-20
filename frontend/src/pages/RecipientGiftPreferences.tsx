import type { EventQuestionnaireAnswers, RecipientQuestionnaireStatus } from '@sss/shared';
import { Card } from '../components/ui/Card';
import { GiftProfileView } from './GiftProfileView';

export const RecipientGiftPreferences = ({
  status,
  answers,
}: {
  status: RecipientQuestionnaireStatus;
  answers?: EventQuestionnaireAnswers;
}) => {
  if (status === 'SHARED' && answers) {
    return <GiftProfileView answers={answers} questions={[]} viewAsRecipient />;
  }

  const message = status === 'NOT_COMPLETED'
    ? "Your recipient hasn't completed their gift profile yet."
    : status === 'NOT_SHARED'
      ? 'Your recipient has chosen not to share their gift preferences.'
      : "We couldn't load your recipient's gift preferences. Please try again later.";

  return <Card role="status"><p>{message}</p></Card>;
};
