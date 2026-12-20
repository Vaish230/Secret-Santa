import { Trophy } from 'lucide-react';
import { LinkButton } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export const LeaderboardPage = () => (
  <div className="sss-animate-in">
    <div className="sss-page-header">
      <div>
        <h1 className="sss-page-title"><Trophy size={27} /><span>Reveal Party leaderboard</span></h1>
        <p className="sss-page-subtitle">Scores are specific to each event’s real Reveal Party rounds.</p>
      </div>
    </div>
    <Card>
      <h2 style={{ marginTop: 0, color: 'var(--color-navy-900)' }}>Open an event to see its scores</h2>
      <p>The event leaderboard appears in Reveal Party after guesses are revealed. This keeps scores attached to the correct event.</p>
      <LinkButton to="/events" variant="primary">Open My Events</LinkButton>
    </Card>
  </div>
);
