import { Badge } from './ui/Card';

export const HostIdentity = ({ displayName }: { displayName?: string }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
    <strong>{displayName?.trim() || 'Event Host'}</strong>
    <Badge tone="gold">Host</Badge>
  </span>
);
