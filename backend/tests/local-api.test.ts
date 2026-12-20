import { once } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalServer } from '../src/local';

describe('local API routing and request safety', () => {
  const servers: ReturnType<typeof createLocalServer>[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map(async (server) => {
      if (server.listening) {
        server.close();
        await once(server, 'close');
      }
    }));
  });

  const start = async () => {
    const server = createLocalServer();
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Local test server did not bind to a TCP port.');
    return `http://127.0.0.1:${address.port}`;
  };

  it('recognizes the event create, manage, invite, and join paths as protected routes', async () => {
    const base = await start();
    const cases: Array<[string, string]> = [
      ['POST', '/orgs/org-1/events'],
      ['GET', '/orgs/org-1/events/event-1/manage'],
      ['POST', '/orgs/org-1/events/event-1/invite'],
      ['POST', '/orgs/org-1/events/event-1/reveal/start'],
      ['POST', '/orgs/org-1/events/event-1/reveal/complete'],
      ['POST', '/events/join'],
      ['GET', '/events'],
      ['POST', '/events'],
      ['GET', '/events/event-1'],
      ['GET', '/events/event-1/manage'],
      ['POST', '/events/event-1/invite'],
      ['POST', '/events/event-1/reveal/start'],
      ['POST', '/events/event-1/reveal/complete'],
      ['GET', '/events/event-1/participants'],
      ['GET', '/events/event-1/questionnaire/me'],
      ['GET', '/events/event-1/matching'],
      ['GET', '/events/event-1/assignment/me'],
      ['GET', '/events/event-1/chat'],
      ['GET', '/events/event-1/chat/unread'],
      ['GET', '/orgs/org-1/events/event-1/restrictions'],
      ['POST', '/orgs/org-1/events/event-1/restrictions'],
      ['DELETE', '/orgs/org-1/events/event-1/restrictions/user-a/user-b'],
      ['GET', '/orgs/org-1/events/event-1/matching'],
      ['POST', '/orgs/org-1/events/event-1/matching/generate'],
      ['GET', '/orgs/org-1/events/event-1/assignment/me'],
      ['GET', '/orgs/org-1/events/event-1/chat'],
      ['POST', '/orgs/org-1/events/event-1/chat'],
      ['GET', '/orgs/org-1/events/event-1/chat/unread'],
      ['POST', '/orgs/org-1/events/event-1/chat/read'],
    ];
    for (const [method, path] of cases) {
      const response = await fetch(`${base}${path}`, { method });
      expect(response.status, `${method} ${path} should be matched and auth-protected`).toBe(401);
      expect(await response.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
    }
  });

  it('rejects request bodies larger than one MiB with a clear 413 response', async () => {
    const base = await start();
    const response = await fetch(`${base}/events/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'x'.repeat(1024 * 1024 + 1),
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: 'PAYLOAD_TOO_LARGE' } });
  });

});
