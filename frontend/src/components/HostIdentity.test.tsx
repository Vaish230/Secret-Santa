import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HostIdentity } from './HostIdentity';

describe('HostIdentity', () => {
  it('shows the Host display name with one Host badge and no account identifiers', () => {
    const html = renderToStaticMarkup(createElement(HostIdentity, { displayName: 'Sommy Priyanand Ambedkar' }));
    expect(html).toContain('Sommy Priyanand Ambedkar');
    expect(html.match(/>Host</g)).toHaveLength(1);
    expect(html).not.toMatch(/@|Cognito|userId/i);
  });

  it('uses a safe label if the Host display name is unavailable', () => {
    const html = renderToStaticMarkup(createElement(HostIdentity, {}));
    expect(html).toContain('Event Host');
    expect(html).toContain('>Host<');
  });
});
