import { Award, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card } from '../components/ui/Card';
import { LEADERBOARD_ENTRIES } from '../data/mockWorkspace';

export const LeaderboardPage = () => {
  const [scope, setScope] = useState<'event' | 'all-time'>('event');

  const multiplier = scope === 'all-time' ? 3 : 1;

  return (
    <div className="sss-animate-in">
      <div className="sss-page-header">
        <div>
          <h1 className="sss-page-title">
            <Trophy size={27} />
            <span>Leaderboard</span>
          </h1>
          <p className="sss-page-subtitle">
            Participation and Reveal Party engagement rankings across your organization.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', background: 'rgba(255,255,255,0.16)', padding: '0.3rem', borderRadius: 'var(--radius-pill)' }}>
          <button
            type="button"
            onClick={() => setScope('event')}
            className={`sss-btn sss-btn-sm ${scope === 'event' ? 'sss-btn-primary' : 'sss-btn-ghost'}`}
            style={{ color: '#fff' }}
          >
            This Event
          </button>
          <button
            type="button"
            onClick={() => setScope('all-time')}
            className={`sss-btn sss-btn-sm ${scope === 'all-time' ? 'sss-btn-primary' : 'sss-btn-ghost'}`}
            style={{ color: '#fff' }}
          >
            All Time
          </button>
        </div>
      </div>

      <Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {LEADERBOARD_ENTRIES.map((entry) => (
            <div
              key={entry.rank}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1rem',
                padding: '0.95rem 1.15rem',
                borderRadius: '14px',
                background: entry.rank === 1 ? 'var(--color-gold-50)' : 'var(--color-ice-50)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <span
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: '50%',
                    display: 'grid',
                    placeItems: 'center',
                    fontWeight: 800,
                    fontSize: 'var(--text-sm)',
                    background:
                      entry.rank === 1
                        ? 'var(--color-gold-500)'
                        : entry.rank === 2
                          ? '#64748b'
                          : entry.rank === 3
                            ? '#b45309'
                            : 'var(--color-navy-800)',
                    color: '#fff',
                  }}
                >
                  {entry.rank}
                </span>

                <div>
                  <div style={{ fontWeight: 700, color: 'var(--color-navy-900)' }}>{entry.name}</div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-500)' }}>
                    {entry.department}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                <Badge tone={entry.rank === 1 ? 'gold' : 'navy'}>
                  <Award size={12} />
                  <span>{entry.badge}</span>
                </Badge>
                <span style={{ fontWeight: 800, color: 'var(--color-navy-900)', minWidth: 68, textAlign: 'right' }}>
                  {entry.points * multiplier} pts
                </span>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
