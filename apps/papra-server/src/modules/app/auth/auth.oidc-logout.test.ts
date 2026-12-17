import type { OidcLogoutServices, ProviderMetadata } from './auth.oidc-logout';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, test } from 'vitest';
import { overrideConfig } from '../../config/config.test-utils';
import { createInMemoryDatabase } from '../database/database.test-utils';
import {
  getEndSessionUrl,
  getSessionSignInSnapshot,
  handleBackchannelLogout,
} from './auth.oidc-logout';
import { sessionsTable } from './auth.tables';

const issuer = 'https://id.example.com';
const backchannelLogoutEvent = 'http://schemas.openid.net/event/backchannel-logout';

const provider = {
  providerId: 'pocket-id',
  providerName: 'Pocket ID',
  clientId: 'papra-client',
  clientSecret: 'secret',
  type: 'oidc' as const,
  discoveryUrl: `${issuer}/.well-known/openid-configuration`,
  endSessionOnSignOut: true,
  backchannelLogout: true,
};

async function createTestKeys() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }] };
  const metadata: ProviderMetadata = {
    issuer,
    jwks_uri: `${issuer}/jwks`,
    end_session_endpoint: `${issuer}/end-session`,
  };

  const oidcLogoutServices: OidcLogoutServices = {
    getProviderMetadata: async () => metadata,
    getKeySet: () => createLocalJWKSet(jwks),
  };

  const signLogoutToken = async (
    claims: Record<string, unknown> = {},
    {
      audience = provider.clientId,
      tokenIssuer = issuer,
      expirationTime = '2m' as string | null,
    } = {},
  ) => {
    const jwt = new SignJWT({
      events: { [backchannelLogoutEvent]: {} },
      sub: 'idp-user-1',
      jti: crypto.randomUUID(),
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1', typ: 'logout+jwt' })
      .setIssuer(tokenIssuer)
      .setAudience(audience)
      .setIssuedAt();

    return (expirationTime === null ? jwt : jwt.setExpirationTime(expirationTime)).sign(privateKey);
  };

  return { oidcLogoutServices, signLogoutToken };
}

async function createTestDatabase() {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  return createInMemoryDatabase({
    users: [
      { id: 'usr_1', email: 'ada@example.com' },
      { id: 'usr_2', email: 'bob@example.com' },
    ],
    accounts: [
      {
        id: 'auth_acc_1',
        userId: 'usr_1',
        providerId: 'pocket-id',
        accountId: 'idp-user-1',
        // Overwritten by a later sign-in in another browser
        idToken: 'newer-id-token-of-ada',
      },
      { id: 'auth_acc_2', userId: 'usr_2', providerId: 'pocket-id', accountId: 'idp-user-2' },
      {
        id: 'auth_acc_3',
        userId: 'usr_1',
        providerId: 'other-idp',
        accountId: 'other-user-1',
        idToken: 'other-id-token-of-ada',
        // Linked after the pocket-id sign-in
        updatedAt: new Date(Date.now() + 1000),
      },
    ],
    sessions: [
      {
        id: 'auth_ses_1',
        userId: 'usr_1',
        token: 't1',
        expiresAt,
        signInProviderId: 'pocket-id',
        signInIdToken: 'id-token-of-ada',
      },
      { id: 'auth_ses_2', userId: 'usr_1', token: 't2', expiresAt },
      { id: 'auth_ses_3', userId: 'usr_2', token: 't3', expiresAt, signInProviderId: 'pocket-id' },
    ],
  });
}

async function getSessionIds({ db }: Awaited<ReturnType<typeof createTestDatabase>>) {
  const sessions = await db
    .select({ id: sessionsTable.id })
    .from(sessionsTable)
    .orderBy(sessionsTable.id);
  return sessions.map(({ id }) => id);
}

describe('auth oidc-logout', () => {
  describe('handleBackchannelLogout', () => {
    test('a valid logout token deletes every Papra session of the user linked to its subject', async () => {
      const { db } = await createTestDatabase();
      const { oidcLogoutServices, signLogoutToken } = await createTestKeys();

      const { deletedSessionsCount } = await handleBackchannelLogout({
        db,
        provider,
        logoutToken: await signLogoutToken({ sid: 'idp-session' }),
        oidcLogoutServices,
      });

      expect(deletedSessionsCount).to.eql(2);
      expect(await getSessionIds({ db })).to.eql(['auth_ses_3']);
    });

    test('a subject without a linked account deletes nothing', async () => {
      const { db } = await createTestDatabase();
      const { oidcLogoutServices, signLogoutToken } = await createTestKeys();

      const { deletedSessionsCount } = await handleBackchannelLogout({
        db,
        provider,
        logoutToken: await signLogoutToken({ sub: 'unknown' }),
        oidcLogoutServices,
      });

      expect(deletedSessionsCount).to.eql(0);
      expect(await getSessionIds({ db })).to.eql(['auth_ses_1', 'auth_ses_2', 'auth_ses_3']);
    });

    test('tokens that are not genuine logout tokens for this client are rejected and change nothing', async () => {
      const { db } = await createTestDatabase();
      const { oidcLogoutServices, signLogoutToken } = await createTestKeys();
      const otherKeys = await createTestKeys();

      const invalidTokens = {
        'an ID token': await signLogoutToken({ events: undefined, nonce: 'n' }),
        'a token with a nonce': await signLogoutToken({ nonce: 'n' }),
        'a token whose logout event is not an object': await signLogoutToken({
          events: { [backchannelLogoutEvent]: null },
        }),
        'a token whose logout event is an array': await signLogoutToken({
          events: { [backchannelLogoutEvent]: [] },
        }),
        'a token without a jti': await signLogoutToken({ jti: undefined }),
        'a token with a non-string jti': await signLogoutToken({ jti: 42 }),
        'a token without an expiration': await signLogoutToken({}, { expirationTime: null }),
        'a token without a subject': await signLogoutToken({ sub: undefined, sid: 'idp-session' }),
        'a token with a null subject': await signLogoutToken({ sub: null }),
        'a token with a non-string subject': await signLogoutToken({ sub: 123 }),
        'a token for another client': await signLogoutToken({}, { audience: 'another-client' }),
        'a token from another issuer': await signLogoutToken(
          {},
          { tokenIssuer: 'https://evil.example.com' },
        ),
        'a token signed with another key': await otherKeys.signLogoutToken(),
        'garbage': 'not-a-jwt',
      };

      for (const [name, logoutToken] of Object.entries(invalidTokens)) {
        await expect(
          handleBackchannelLogout({ db, provider, logoutToken, oidcLogoutServices }),
          name,
        ).rejects.toMatchObject({ code: 'auth.oidc.invalid_logout_token' });
      }

      expect(await getSessionIds({ db })).to.eql(['auth_ses_1', 'auth_ses_2', 'auth_ses_3']);
    });
  });

  describe('getEndSessionUrl', () => {
    test('the url ends the provider session with the stored ID token as a hint and returns to the login page', async () => {
      const { db } = await createTestDatabase();
      const { oidcLogoutServices } = await createTestKeys();
      const config = overrideConfig({
        appBaseUrl: 'https://papra.example.com',
        auth: { providers: { customs: [provider] } },
      });

      const { url } = await getEndSessionUrl({
        db,
        config,
        userId: 'usr_1',
        sessionId: 'auth_ses_1',
        oidcLogoutServices,
      });

      const parsed = new URL(url ?? '');
      expect(`${parsed.origin}${parsed.pathname}`).to.eql(`${issuer}/end-session`);
      expect(Object.fromEntries(parsed.searchParams)).to.eql({
        id_token_hint: 'id-token-of-ada',
        client_id: 'papra-client',
        post_logout_redirect_uri: 'https://papra.example.com/login',
      });
    });

    test('there is no url when the option is off, the user has no ID token, or the provider has no end-session endpoint', async () => {
      const { db } = await createTestDatabase();
      const { oidcLogoutServices } = await createTestKeys();
      const configFor = (endSessionOnSignOut: boolean) =>
        overrideConfig({
          appBaseUrl: 'https://papra.example.com',
          auth: { providers: { customs: [{ ...provider, endSessionOnSignOut }] } },
        });

      expect(
        await getEndSessionUrl({
          db,
          config: configFor(false),
          userId: 'usr_1',
          sessionId: 'auth_ses_1',
          oidcLogoutServices,
        }),
      ).to.eql({ url: null });
      expect(
        await getEndSessionUrl({
          db,
          config: configFor(true),
          userId: 'usr_2',
          sessionId: 'auth_ses_3',
          oidcLogoutServices,
        }),
      ).to.eql({ url: null });
      expect(
        await getEndSessionUrl({
          db,
          config: configFor(true),
          userId: 'usr_1',
          sessionId: 'auth_ses_1',
          oidcLogoutServices: {
            ...oidcLogoutServices,
            getProviderMetadata: async () => ({ issuer }),
          },
        }),
      ).to.eql({ url: null });
    });

    test("the url uses the ID token of this session's sign-in, not one a later sign-in stored on the account", async () => {
      const { db } = await createTestDatabase();
      const { oidcLogoutServices } = await createTestKeys();
      const config = overrideConfig({
        appBaseUrl: 'https://papra.example.com',
        auth: { providers: { customs: [provider] } },
      });

      const { url } = await getEndSessionUrl({
        db,
        config,
        userId: 'usr_1',
        sessionId: 'auth_ses_1',
        oidcLogoutServices,
      });

      expect(new URL(url ?? '').searchParams.get('id_token_hint')).to.eql('id-token-of-ada');
    });

    test('the url targets the provider this session signed in with, not the most recently linked one', async () => {
      const { db } = await createTestDatabase();
      const { oidcLogoutServices } = await createTestKeys();
      const otherProvider = { ...provider, providerId: 'other-idp', clientId: 'other-client' };
      const config = overrideConfig({
        appBaseUrl: 'https://papra.example.com',
        auth: { providers: { customs: [provider, otherProvider] } },
      });

      const { url } = await getEndSessionUrl({
        db,
        config,
        userId: 'usr_1',
        sessionId: 'auth_ses_1',
        oidcLogoutServices,
      });

      expect(new URL(url ?? '').searchParams.get('id_token_hint')).to.eql('id-token-of-ada');
    });

    test('a session that did not sign in with a custom provider, or belongs to someone else, gets no url', async () => {
      const { db } = await createTestDatabase();
      const { oidcLogoutServices } = await createTestKeys();
      const config = overrideConfig({
        appBaseUrl: 'https://papra.example.com',
        auth: { providers: { customs: [provider] } },
      });

      expect(
        await getEndSessionUrl({
          db,
          config,
          userId: 'usr_1',
          sessionId: 'auth_ses_2',
          oidcLogoutServices,
        }),
      ).to.eql({ url: null });
      expect(
        await getEndSessionUrl({
          db,
          config,
          userId: 'usr_1',
          sessionId: 'auth_ses_3',
          oidcLogoutServices,
        }),
      ).to.eql({ url: null });
    });
  });

  describe('getSessionSignInSnapshot', () => {
    test('a sign-in with a custom provider keeps the provider and the ID token the account holds at that moment', async () => {
      const { db } = await createTestDatabase();
      const config = overrideConfig({ auth: { providers: { customs: [provider] } } });

      expect(
        await getSessionSignInSnapshot({ db, config, userId: 'usr_1', providerId: 'pocket-id' }),
      ).to.eql({ signInProviderId: 'pocket-id', signInIdToken: 'newer-id-token-of-ada' });
      expect(
        await getSessionSignInSnapshot({ db, config, userId: 'usr_2', providerId: 'pocket-id' }),
      ).to.eql({ signInProviderId: 'pocket-id', signInIdToken: null });
    });

    test('any other sign-in method keeps nothing', async () => {
      const { db } = await createTestDatabase();
      const config = overrideConfig({ auth: { providers: { customs: [provider] } } });

      expect(
        await getSessionSignInSnapshot({ db, config, userId: 'usr_1', providerId: 'other-idp' }),
      ).to.eql(null);
      expect(
        await getSessionSignInSnapshot({ db, config, userId: 'usr_1', providerId: undefined }),
      ).to.eql(null);
    });
  });
});
