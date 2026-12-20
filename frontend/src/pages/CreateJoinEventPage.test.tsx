import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { CreateJoinEventPage } from './CreateJoinEventPage';

describe('standalone event creation form', () => {
  it('collects event details without requiring a Group selection', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/events/new'] }, createElement(
      Routes, null, createElement(Route, { path: '/events/new', element: createElement(CreateJoinEventPage) }),
    )));

    expect(html).toContain('Event Name');
    expect(html).toContain('Event Theme &amp; Description');
    expect(html).toContain('Gift Budget Range');
    expect(html).toContain('Currency');
    expect(html).toContain('Exchange Date');
    expect(html).toContain('Participation Deadline');
    expect(html).not.toContain('event-organization');
    expect(html).not.toContain('Create or join a group first');
  });
});
