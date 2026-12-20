import { PartyPopper } from 'lucide-react';
import { LinkButton } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export const RevealPartyPage = () => (
  <div className="sss-animate-in">
    <div className="sss-page-header">
      <div>
        <h1 className="sss-page-title"><PartyPopper size={27} /><span>Reveal Party</span></h1>
        <p className="sss-page-subtitle">Reveal Party runs inside an event so every round stays tied to its real Secret Santa draw.</p>
      </div>
    </div>
    <Card>
      <h2 style={{ marginTop: 0, color: 'var(--color-navy-900)' }}>Choose an event</h2>
      <p>Open an event dashboard and select Reveal Party to start the shared guessing rounds.</p>
      <LinkButton to="/events" variant="primary">Open My Events</LinkButton>
    </Card>
  </div>
);
