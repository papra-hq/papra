import { describe, expect, test } from 'vitest';
import { overrideConfig } from '../../config/config.test-utils';
import { createInMemoryDatabase } from '../database/database.test-utils';
import { createServer } from '../server';
import { createTestServerDependencies } from '../server.test-utils';

const provider = {
  providerId: 'pocket-id',
  providerName: 'Pocket ID',
  clientId: 'papra-client',
  clientSecret: 'secret',
  type: 'oidc' as const,
  discoveryUrl: 'https://id.example.com/.well-known/openid-configuration',
};

async function createApp({ backchannelLogout }: { backchannelLogout: boolean }) {
  const { db } = await createInMemoryDatabase();
  const config = overrideConfig({
    auth: { providers: { customs: [{ ...provider, backchannelLogout }] } },
  });
  const { app } = createServer(createTestServerDependencies({ db, config }));
  return { app };
}

const postLogout = (body: string) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body,
});

describe('oidc logout routes', () => {
  test('back-channel logout is only reachable for providers that enable it', async () => {
    const { app } = await createApp({ backchannelLogout: false });

    const response = await app.request(
      '/api/oidc/backchannel-logout/pocket-id',
      postLogout('logout_token=x'),
    );
    expect(response.status).to.eql(404);

    const unknown = await app.request(
      '/api/oidc/backchannel-logout/unknown',
      postLogout('logout_token=x'),
    );
    expect(unknown.status).to.eql(404);
  });

  test('a request without a logout token is rejected and not cached', async () => {
    const { app } = await createApp({ backchannelLogout: true });

    const response = await app.request('/api/oidc/backchannel-logout/pocket-id', postLogout(''));

    expect(response.status).to.eql(400);
    expect(response.headers.get('Cache-Control')).to.eql('no-store');
    expect(await response.json()).to.eql({
      error: {
        code: 'auth.oidc.invalid_logout_token',
        message: 'The logout_token parameter is missing',
      },
    });
  });

  test('the end-session url needs a signed-in user', async () => {
    const { app } = await createApp({ backchannelLogout: true });

    const response = await app.request('/api/oidc/end-session-url');
    expect(response.status).to.eql(401);
  });
});
