import { describe, expect, it } from 'vitest';
import { eventApiPath, eventDashboardUrl, eventRevealUrl } from './event-route';

describe('event-centric navigation', () => {
  it('builds standalone event URLs without an organization id', () => {
    const event = { id: 'event-1' };
    expect(eventApiPath(event, '/invite')).toBe('/events/event-1/invite');
    expect(eventDashboardUrl(event)).toBe('/events/event-1');
    expect(eventRevealUrl(event)).toBe('/events/event-1/reveal');
  });

  it('keeps organization-linked event URLs unchanged', () => {
    const event = { id: 'event-2', orgId: 'group-1' };
    expect(eventApiPath(event, '/matching')).toBe('/orgs/group-1/events/event-2/matching');
    expect(eventDashboardUrl(event, { orgName: 'Friends', tab: 'settings' })).toBe('/events/event-2?orgId=group-1&orgName=Friends&tab=settings');
    expect(eventRevealUrl(event, 'Friends')).toBe('/events/event-2/reveal?orgId=group-1&orgName=Friends');
  });
});
