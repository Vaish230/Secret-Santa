import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { HomePage } from './HomePage';
import { GiftIdeasPage } from './GiftIdeasPage';

describe('homepage and sample gift ideas', () => {
  it('explains the event flow and answers common questions', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(HomePage)));
    expect(html).toContain('How it works');
    expect(html).toContain('Frequently asked questions');
    expect(html).toContain('How do participants join?');
    expect(html).toContain('sss-home-roadmap');
    expect(html).toContain('Privately discover your recipient');
    expect(html).toContain('Immediately after matching');
    expect(html).toContain('The Host starts');
    expect(html).toContain('5-second clue reveal');
    expect(html).toContain('5 points in the first stage, 3 in the second or 1 in the third');
  });

  it('labels static gift suggestions as samples without a hardcoded person or AI claim', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(GiftIdeasPage)));
    expect(html).toContain('Sample ideas');
    expect(html).not.toContain('Sneha Kulkarni');
    expect(html).not.toContain('AI-Curated');
    expect(html).not.toContain('% Match');
  });
});
