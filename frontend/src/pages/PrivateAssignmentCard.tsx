import { Calendar, Gift, Lock, ShieldCheck, Wallet } from 'lucide-react';
import type { EventAssignmentView } from '@sss/shared';
import type { ReactNode } from 'react';
import { Badge, Card } from '../components/ui/Card';
import { WinterGiftIllustration } from '../components/ui/FestiveIllustrations';
import { RecipientGiftPreferences } from './RecipientGiftPreferences';

export const PrivateAssignmentCard = ({
  assignment,
  className,
  action,
}: {
  assignment: EventAssignmentView;
  className?: string;
  action?: ReactNode;
}) => (
  <>
    <style>{`.sss-private-assignment-grid { display:grid; grid-template-columns:minmax(0, 210px) minmax(0, 1fr); gap:clamp(1rem, 4vw, 2rem); align-items:center; } @media(max-width:620px) { .sss-private-assignment-grid { grid-template-columns:minmax(0, 1fr); } }`}</style>
    <Card dark className={className} style={{ overflow: 'hidden', padding: 'clamp(1.25rem, 5vw, 2.5rem)', background: 'linear-gradient(145deg, #153e37 0%, #102d45 56%, #692533 100%)' }}>
      <div className="sss-private-assignment-grid">
        <WinterGiftIllustration style={{ width: '100%', height: 'auto' }} />
        <div>
          <div aria-hidden="true" style={{ color: '#ffe6a6', marginBottom: '.5rem' }}><Gift size={24} /></div>
          <Badge tone="gold"><Gift size={13} /> You are gifting to</Badge>
          <h2 style={{ margin: '.8rem 0 1rem', color: '#fff', fontWeight: 800, fontSize: 'clamp(2rem, 6vw, 3.4rem)', lineHeight: 1.08, overflowWrap: 'anywhere' }}>
            {assignment.recipientDisplayName.trim()}
          </h2>
          <div style={{ display: 'grid', gap: '.55rem', color: 'var(--color-ice-200)', fontSize: 'var(--text-sm)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}><Gift size={15} />{assignment.eventName}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}><Wallet size={15} />{assignment.currency || 'INR'} {assignment.minBudget} – {assignment.maxBudget}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}><Calendar size={15} />Exchange date: {assignment.eventDate}</span>
          </div>
        </div>
      </div>
      {action}
      <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', color: 'var(--color-ice-200)', fontSize: 'var(--text-xs)', marginTop: '1rem' }}>
        <Lock size={13} /><ShieldCheck size={13} /> Only you can see this assignment.
      </div>
    </Card>
    <RecipientGiftPreferences status={assignment.recipientQuestionnaireStatus} answers={assignment.recipientQuestionnaire} />
  </>
);
