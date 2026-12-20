import type { EventSummary } from '@sss/shared';

export const eventApiPath = (event: Pick<EventSummary, 'id' | 'orgId'>, suffix = '') => {
  const eventPath = event.orgId
    ? `/orgs/${encodeURIComponent(event.orgId)}/events/${encodeURIComponent(event.id)}`
    : `/events/${encodeURIComponent(event.id)}`;
  return `${eventPath}${suffix}`;
};

export const eventDashboardUrl = (event: Pick<EventSummary, 'id' | 'orgId'>, options?: { orgName?: string; tab?: string }) => {
  const query = new URLSearchParams();
  if (event.orgId) query.set('orgId', event.orgId);
  if (options?.orgName) query.set('orgName', options.orgName);
  if (options?.tab) query.set('tab', options.tab);
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return `/events/${encodeURIComponent(event.id)}${suffix}`;
};

export const eventRevealUrl = (event: Pick<EventSummary, 'id' | 'orgId'>, orgName?: string) => {
  const query = new URLSearchParams();
  if (event.orgId) query.set('orgId', event.orgId);
  if (orgName) query.set('orgName', orgName);
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return `/events/${encodeURIComponent(event.id)}/reveal${suffix}`;
};
