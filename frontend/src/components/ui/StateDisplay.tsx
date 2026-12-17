import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from './Card';

export const LoadingState = ({ label = 'Loading festive workspace…' }: { label?: string }) => (
  <Card style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.75rem', padding: '3rem' }}>
    <Loader2 size={20} style={{ color: 'var(--color-royal-600)' }} />
    <span style={{ color: 'var(--color-ink-700)', fontWeight: 500 }}>{label}</span>
  </Card>
);

export const EmptyState = ({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) => (
  <Card style={{ textAlign: 'center', padding: '3rem 1.5rem' }}>
    <div
      style={{
        width: 48,
        height: 48,
        margin: '0 auto 1rem',
        borderRadius: '14px',
        background: 'var(--color-ice-100)',
        color: 'var(--color-navy-800)',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <Inbox size={24} />
    </div>
    <h3 style={{ fontSize: 'var(--text-lg)', color: 'var(--color-navy-900)' }}>{title}</h3>
    <p style={{ marginTop: '0.4rem', color: 'var(--color-ink-500)', fontSize: 'var(--text-sm)' }}>
      {description}
    </p>
    {action && <div style={{ marginTop: '1.25rem' }}>{action}</div>}
  </Card>
);

export const ErrorState = ({ message }: { message: string }) => (
  <Card style={{ borderColor: 'rgba(200, 30, 58, 0.25)', background: 'var(--color-crimson-50)' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'var(--color-crimson-700)' }}>
      <AlertTriangle size={20} />
      <span style={{ fontWeight: 600 }}>{message}</span>
    </div>
  </Card>
);
