import type { OidcLogoutServices, ProviderMetadata } from './auth.oidc-logout';
import { symmetricDecrypt } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, UnsecuredJWT } from 'jose';
import { describe, expect, test } from 'vitest';
import { overrideConfig } from '../../config/config.test-utils';
import { createInMemoryDatabase } from '../database/database.test-utils';
import { createEventServices } from '../events/events.services';
import { createAuthEmailsServices } from './auth.emails.services';
import {
  createOidcLogoutServices,
  createSignInSnapshotRecorder,
  getEndSessionUrl,
  createSessionReplacementTracker,
  handleBackchannelLogout,
  isTrustedProviderUrl,
} from './auth.oidc-logout';
import { getAuth } from './auth.services';
import { accountsTable, sessionsTable, twoFactorTable } from './auth.tables';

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
    test('a logout token with only a subject deletes every Papra session of the user linked to it', async () => {
      const { db } = await createTestDatabase();
      const { oidcLogoutServices, signLogoutToken } = await createTestKeys();

      const { deletedSessionsCount } = await handleBackchannelLogout({
        db,
        provider,
        logoutToken: await signLogoutToken(),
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
        'a token with neither a subject nor a sid': await signLogoutToken({ sub: undefined }),
        'a token with a non-string sid': await signLogoutToken({ sid: 42 }),
        'a token with an empty sid': await signLogoutToken({ sid: '' }),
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

    test('a logout token with a sid deletes only the sessions signed in through that provider session', async () => {
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      const { db } = await createInMemoryDatabase({
        users: [
          { id: 'usr_1', email: 'ada@example.com' },
          { id: 'usr_2', email: 'bob@example.com' },
        ],
        accounts: [
          { id: 'auth_acc_1', userId: 'usr_1', providerId: 'pocket-id', accountId: 'idp-user-1' },
          { id: 'auth_acc_2', userId: 'usr_2', providerId: 'pocket-id', accountId: 'idp-user-2' },
        ],
        sessions: [
          // Browser A and browser B, each with its own provider session
          {
            id: 'auth_ses_a',
            userId: 'usr_1',
            token: 'ta',
            expiresAt,
            signInProviderId: 'pocket-id',
            signInSid: 'idp-session-a',
          },
          {
            id: 'auth_ses_b',
            userId: 'usr_1',
            token: 'tb',
            expiresAt,
            signInProviderId: 'pocket-id',
            signInSid: 'idp-session-b',
          },
          // Signed in before Papra kept the sid
          {
            id: 'auth_ses_c',
            userId: 'usr_1',
            token: 'tc',
            expiresAt,
            signInProviderId: 'pocket-id',
          },
          // Signed in with a password
          { id: 'auth_ses_d', userId: 'usr_1', token: 'td', expiresAt },
          // Another user's session without a known sid
          {
            id: 'auth_ses_e',
            userId: 'usr_2',
            token: 'te',
            expiresAt,
            signInProviderId: 'pocket-id',
          },
        ],
      });
      const { oidcLogoutServices, signLogoutToken } = await createTestKeys();

      const { deletedSessionsCount } = await handleBackchannelLogout({
        db,
        provider,
        logoutToken: await signLogoutToken({ sid: 'idp-session-a' }),
        oidcLogoutServices,
      });

      // Only A ends: a session with no known sid is not matched by a sid
      expect(deletedSessionsCount).to.eql(1);
      expect(await getSessionIds({ db })).to.eql([
        'auth_ses_b',
        'auth_ses_c',
        'auth_ses_d',
        'auth_ses_e',
      ]);

      // A token with only a sid ends that provider session alone
      await handleBackchannelLogout({
        db,
        provider,
        logoutToken: await signLogoutToken({ sub: undefined, sid: 'idp-session-b' }),
        oidcLogoutServices,
      });

      expect(await getSessionIds({ db })).to.eql(['auth_ses_c', 'auth_ses_d', 'auth_ses_e']);
    });

    test('a sid with a subject only matches sessions of the user linked to that subject', async () => {
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      const { db } = await createInMemoryDatabase({
        users: [
          { id: 'usr_1', email: 'ada@example.com' },
          { id: 'usr_2', email: 'bob@example.com' },
        ],
        accounts: [
          { id: 'auth_acc_1', userId: 'usr_1', providerId: 'pocket-id', accountId: 'idp-user-1' },
        ],
        sessions: [
          {
            id: 'auth_ses_1',
            userId: 'usr_2',
            token: 't1',
            expiresAt,
            signInProviderId: 'pocket-id',
            signInSid: 'idp-session-a',
          },
        ],
      });
      const { oidcLogoutServices, signLogoutToken } = await createTestKeys();

      const { deletedSessionsCount } = await handleBackchannelLogout({
        db,
        provider,
        logoutToken: await signLogoutToken({ sid: 'idp-session-a' }),
        oidcLogoutServices,
      });

      expect(deletedSessionsCount).to.eql(0);

      // A subject with no linked account matches no session either
      const unknownSubject = await handleBackchannelLogout({
        db,
        provider,
        logoutToken: await signLogoutToken({ sub: 'unknown', sid: 'idp-session-a' }),
        oidcLogoutServices,
      });

      expect(unknownSubject.deletedSessionsCount).to.eql(0);
    });

    test('a sid only matches sessions of the provider that sent the token', async () => {
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      const { db } = await createInMemoryDatabase({
        users: [{ id: 'usr_1', email: 'ada@example.com' }],
        sessions: [
          {
            id: 'auth_ses_1',
            userId: 'usr_1',
            token: 't1',
            expiresAt,
            signInProviderId: 'other-idp',
            signInSid: 'shared-sid',
          },
        ],
      });
      const { oidcLogoutServices, signLogoutToken } = await createTestKeys();

      const { deletedSessionsCount } = await handleBackchannelLogout({
        db,
        provider,
        logoutToken: await signLogoutToken({ sub: undefined, sid: 'shared-sid' }),
        oidcLogoutServices,
      });

      expect(deletedSessionsCount).to.eql(0);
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

  describe('createSignInSnapshotRecorder', () => {
    test('a sign-in with a custom provider keeps the provider and the ID token its own callback wrote', async () => {
      const config = overrideConfig({ auth: { providers: { customs: [provider] } } });
      const recorder = createSignInSnapshotRecorder({ config });
      const context = { params: { providerId: 'pocket-id' } };

      recorder.recordAccountTokens({ account: { idToken: 'id-token-of-ada' }, context });

      expect(recorder.takeSessionSignInSnapshot({ context })).to.eql({
        signInProviderId: 'pocket-id',
        signInIdToken: 'id-token-of-ada',
        signInSid: null,
      });
      // A callback without an ID token keeps the provider but no hint
      expect(recorder.takeSessionSignInSnapshot({ context })).to.eql({
        signInProviderId: 'pocket-id',
        signInIdToken: null,
        signInSid: null,
      });
    });

    test('the provider session ID of the sign-in ID token is kept with the session', async () => {
      const config = overrideConfig({ auth: { providers: { customs: [provider] } } });
      const recorder = createSignInSnapshotRecorder({ config });
      const idToken = new UnsecuredJWT({ sid: 'idp-session-a' }).encode();
      const context = { params: { providerId: 'pocket-id' } };

      recorder.recordAccountTokens({ account: { idToken }, context });

      expect(recorder.takeSessionSignInSnapshot({ context })).to.eql({
        signInProviderId: 'pocket-id',
        signInIdToken: idToken,
        signInSid: 'idp-session-a',
      });
    });

    test('any other sign-in method keeps nothing', async () => {
      const config = overrideConfig({ auth: { providers: { customs: [provider] } } });
      const recorder = createSignInSnapshotRecorder({ config });

      for (const context of [{ params: { providerId: 'other-idp' } }, { params: {} }, {}, null]) {
        recorder.recordAccountTokens({ account: { idToken: 'some-id-token' }, context });

        expect(recorder.takeSessionSignInSnapshot({ context })).to.eql(null);
      }
    });

    test('concurrent sign-ins to the same account each keep the ID token of their own callback', async () => {
      const { db } = await createTestDatabase();
      const config = overrideConfig({ auth: { providers: { customs: [provider] } } });
      const { auth } = getAuth({
        db,
        config,
        authEmailsServices: createAuthEmailsServices({
          emailsServices: { name: 'test', sendEmail: async () => {} },
        }),
        eventServices: createEventServices(),
      });
      const hooks = auth.options.databaseHooks;

      // Better Auth gives every request its own endpoint context object
      const callbackA = { params: { providerId: 'pocket-id' } };
      const callbackB = { params: { providerId: 'pocket-id' } };

      const writeAccountTokens = async ({
        idToken,
        context,
      }: {
        idToken: string;
        context: object;
      }) => {
        await hooks?.account?.update?.before?.({ idToken }, context as never);
        await db.update(accountsTable).set({ idToken }).where(eq(accountsTable.id, 'auth_acc_1'));
      };
      const createSession = async ({ context }: { context: object }) => {
        const session = { userId: 'usr_1', token: 'token', expiresAt: new Date() };
        const result = await hooks?.session?.create?.before?.(session as never, context as never);

        return result === undefined ? session : result.data;
      };

      // B writes its token to the shared account after A wrote its own, but before A creates its session
      await writeAccountTokens({ idToken: 'id-token-of-callback-a', context: callbackA });
      await writeAccountTokens({ idToken: 'id-token-of-callback-b', context: callbackB });

      expect(await createSession({ context: callbackA })).to.include({
        signInProviderId: 'pocket-id',
        signInIdToken: 'id-token-of-callback-a',
      });
      expect(await createSession({ context: callbackB })).to.include({
        signInProviderId: 'pocket-id',
        signInIdToken: 'id-token-of-callback-b',
      });
    });
  });

  describe('isTrustedProviderUrl', () => {
    test('https is always trusted, plain http only for hosts that cannot be public', () => {
      const trusted = [
        'https://id.example.com/.well-known/openid-configuration',
        'https://203.0.113.7/jwks',
        // Docker service names and other single-label hosts
        'http://keycloak:8080/realms/papra/.well-known/openid-configuration',
        'http://pocket-id/jwks',
        'http://localhost:8080/jwks',
        'http://auth.localhost/jwks',
        'http://127.0.0.1:8080/jwks',
        'http://10.0.0.5/jwks',
        'http://172.18.0.3:8080/jwks',
        'http://192.168.1.20/jwks',
        'http://100.92.10.4/jwks',
        'http://[::1]:8080/jwks',
        'http://[fd12:3456::1]/jwks',
        'http://id.svc.internal:8090/jwks',
        'http://keycloak.local/jwks',
        'http://sso.lan/jwks',
        'http://sso.home.arpa/jwks',
      ];
      const untrusted = [
        'http://id.example.com/.well-known/openid-configuration',
        'http://203.0.113.7/jwks',
        'http://172.32.0.1/jwks',
        'http://100.128.0.1/jwks',
        'http://[2001:db8::1]/jwks',
        // Link-local, including the cloud metadata address
        'http://169.254.169.254/latest/meta-data',
        'http://[fe80::1]/jwks',
        // Leading zeros dropped by the URL parser, not unique local addresses
        'http://[00fc::1]/jwks',
        'http://[0fc0::1]/jwks',
        'http://[0fe8::1]/jwks',
        'http://internal.example.com/jwks',
        'ftp://id.example.com/jwks',
        'javascript:alert(1)',
        'not a url',
      ];

      for (const url of trusted) {
        expect(isTrustedProviderUrl({ url }), url).to.eql(true);
      }

      for (const url of untrusted) {
        expect(isTrustedProviderUrl({ url }), url).to.eql(false);
      }
    });

    test('a provider that must stay on https accepts no http url, internal or not', () => {
      expect(
        isTrustedProviderUrl({ url: 'https://id.example.com/jwks', requireHttps: true }),
      ).to.eql(true);
      expect(
        isTrustedProviderUrl({ url: 'http://keycloak:8080/certs', requireHttps: true }),
      ).to.eql(false);
    });
  });

  describe('createOidcLogoutServices', () => {
    const discoveryDocument = {
      issuer,
      jwks_uri: `${issuer}/jwks`,
      end_session_endpoint: `${issuer}/end-session`,
    };

    const createFakeFetch = (responses: Record<string, () => Response>) => {
      const requestedUrls: string[] = [];
      const fakeFetch = (async (input: string | URL | Request) => {
        const url = input instanceof Request ? input.url : input.toString();
        requestedUrls.push(url);
        const respond = responses[url];

        if (respond === undefined) {
          throw new Error(`Unexpected request to ${url}`);
        }

        return respond();
      }) as typeof fetch;

      return { fakeFetch, requestedUrls };
    };

    const redirectTo = (location: string) => () =>
      new Response(null, { status: 302, headers: { location } });

    test('discovery follows redirects between trusted URLs', async () => {
      const { fakeFetch, requestedUrls } = createFakeFetch({
        [provider.discoveryUrl]: redirectTo('https://login.example.com/openid-configuration'),
        'https://login.example.com/openid-configuration': () => Response.json(discoveryDocument),
      });
      const services = createOidcLogoutServices({ fetch: fakeFetch });

      expect(await services.getProviderMetadata({ provider })).to.eql(discoveryDocument);
      expect(requestedUrls).to.eql([
        provider.discoveryUrl,
        'https://login.example.com/openid-configuration',
      ]);
    });

    test('an internal provider, such as a Docker service, can be reached over plain http', async () => {
      const discoveryUrl = 'http://keycloak:8080/realms/papra/.well-known/openid-configuration';
      const { fakeFetch } = createFakeFetch({
        [discoveryUrl]: () =>
          Response.json({ ...discoveryDocument, jwks_uri: 'http://keycloak:8080/certs' }),
      });
      const services = createOidcLogoutServices({ fetch: fakeFetch });
      const internalProvider = { ...provider, discoveryUrl };

      const metadata = await services.getProviderMetadata({ provider: internalProvider });

      expect(() => services.getKeySet({ provider: internalProvider, metadata })).not.toThrow();
    });

    test('an http discovery url on a public host is refused before any request', async () => {
      const { fakeFetch, requestedUrls } = createFakeFetch({});
      const services = createOidcLogoutServices({ fetch: fakeFetch });

      await expect(
        services.getProviderMetadata({
          provider: {
            ...provider,
            discoveryUrl: 'http://id.example.com/.well-known/openid-configuration',
          },
        }),
      ).rejects.toThrow(/insecure URL/);
      expect(requestedUrls).to.eql([]);
    });

    test('a discovery redirect to a public http url is refused before it is followed', async () => {
      const { fakeFetch, requestedUrls } = createFakeFetch({
        [provider.discoveryUrl]: redirectTo('http://attacker.example.com/openid-configuration'),
      });
      const services = createOidcLogoutServices({ fetch: fakeFetch });

      await expect(services.getProviderMetadata({ provider })).rejects.toThrow(/insecure URL/);
      expect(requestedUrls).to.eql([provider.discoveryUrl]);
    });

    test('a discovery redirect from https down to internal http is refused', async () => {
      const { fakeFetch, requestedUrls } = createFakeFetch({
        [provider.discoveryUrl]: redirectTo('http://169.254.169.254/latest/meta-data'),
      });
      const services = createOidcLogoutServices({ fetch: fakeFetch });

      await expect(services.getProviderMetadata({ provider })).rejects.toThrow(/insecure URL/);
      expect(requestedUrls).to.eql([provider.discoveryUrl]);

      const { fakeFetch: internalFetch, requestedUrls: internalRequests } = createFakeFetch({
        [provider.discoveryUrl]: redirectTo('http://keycloak:8080/openid-configuration'),
      });

      await expect(
        createOidcLogoutServices({ fetch: internalFetch }).getProviderMetadata({ provider }),
      ).rejects.toThrow(/insecure URL/);
      expect(internalRequests).to.eql([provider.discoveryUrl]);
    });

    test('discovery follows relative redirects and gives up after too many', async () => {
      const { fakeFetch } = createFakeFetch({
        [provider.discoveryUrl]: redirectTo('/hop-1'),
        [`${issuer}/hop-1`]: redirectTo('/hop-2'),
        [`${issuer}/hop-2`]: redirectTo('/hop-3'),
        [`${issuer}/hop-3`]: redirectTo('/hop-4'),
        [`${issuer}/hop-4`]: redirectTo('/hop-5'),
        [`${issuer}/hop-5`]: redirectTo('/hop-6'),
      });

      await expect(
        createOidcLogoutServices({ fetch: fakeFetch }).getProviderMetadata({ provider }),
      ).rejects.toThrow(/redirected too many times/);
    });

    test('an https provider cannot point Papra at an internal http key set', () => {
      expect(() =>
        createOidcLogoutServices().getKeySet({
          provider,
          metadata: { issuer, jwks_uri: 'http://keycloak:8080/certs' },
        }),
      ).toThrow(/insecure URL/);
    });

    test('an http key set url on a public host is refused', () => {
      const services = createOidcLogoutServices();

      expect(() =>
        services.getKeySet({
          provider,
          metadata: { issuer, jwks_uri: 'http://id.example.com/jwks' },
        }),
      ).toThrow(/insecure URL/);
    });
  });

  describe('getEndSessionUrl over plain http', () => {
    test('an http end-session endpoint on a public host gets no url, so the ID token is not sent in cleartext', async () => {
      const { db } = await createTestDatabase();
      const config = overrideConfig({
        appBaseUrl: 'https://papra.example.com',
        auth: { providers: { customs: [provider] } },
      });

      const { url } = await getEndSessionUrl({
        db,
        config,
        userId: 'usr_1',
        sessionId: 'auth_ses_1',
        oidcLogoutServices: {
          getProviderMetadata: async () => ({
            issuer,
            end_session_endpoint: 'http://id.example.com/end-session',
          }),
          getKeySet: () => {
            throw new Error('not used');
          },
        },
      });

      expect(url).to.eql(null);
    });

    test('an https provider advertising an internal http end-session endpoint gets no url', async () => {
      const { db } = await createTestDatabase();
      const config = overrideConfig({
        appBaseUrl: 'https://papra.example.com',
        auth: { providers: { customs: [provider] } },
      });

      const { url } = await getEndSessionUrl({
        db,
        config,
        userId: 'usr_1',
        sessionId: 'auth_ses_1',
        oidcLogoutServices: {
          getProviderMetadata: async () => ({
            issuer,
            end_session_endpoint: 'http://localhost:8080/end-session',
          }),
          getKeySet: () => {
            throw new Error('not used');
          },
        },
      });

      expect(url).to.eql(null);
    });
  });

  describe('session replacement', () => {
    test('turning two-factor authentication on or off keeps the sign-in snapshot on the replacement session', async () => {
      const { db } = await createInMemoryDatabase();
      const config = overrideConfig({ auth: { providers: { customs: [provider] } } });
      const { auth } = getAuth({
        db,
        config,
        authEmailsServices: createAuthEmailsServices({
          emailsServices: { name: 'test', sendEmail: async () => {} },
        }),
        eventServices: createEventServices(),
      });
      const password = 'StrongPassword123!';
      const snapshot = {
        signInProviderId: 'pocket-id',
        signInIdToken: 'id-token-of-ada',
        signInSid: 'idp-session-a',
      };
      const getSessionCookie = (headers: Headers) => {
        const cookie = headers.getSetCookie().find((value) => value.includes('session_token='));
        return cookie?.split(';')[0] ?? '';
      };
      const getSessions = async () =>
        db
          .select({
            id: sessionsTable.id,
            signInProviderId: sessionsTable.signInProviderId,
            signInIdToken: sessionsTable.signInIdToken,
            signInSid: sessionsTable.signInSid,
          })
          .from(sessionsTable);

      const signUp = await auth.api.signUpEmail({
        body: { email: 'ada@example.com', password, name: 'Ada' },
        returnHeaders: true,
      });
      // As if this session came from a pocket-id sign-in
      await db.update(sessionsTable).set(snapshot);
      const [signUpSession] = await getSessions();

      const signUpCookie = getSessionCookie(signUp.headers);
      await auth.api.enableTwoFactor({
        body: { password },
        headers: new Headers({ cookie: signUpCookie }),
      });

      // Two-factor authentication is turned on, and the session replaced, once the first TOTP code is verified
      const [twoFactor] = await db.select({ secret: twoFactorTable.secret }).from(twoFactorTable);
      const secret = await symmetricDecrypt({
        key: config.auth.secret,
        data: twoFactor?.secret ?? '',
      });
      const { code } = await auth.api.generateTOTP({ body: { secret } });
      const enable = await auth.api.verifyTOTP({
        body: { code },
        headers: new Headers({ cookie: signUpCookie }),
        returnHeaders: true,
      });

      const afterEnable = await getSessions();
      expect(afterEnable).to.have.length(1);
      expect(afterEnable[0]?.id).not.to.eql(signUpSession?.id);
      expect(afterEnable[0]).to.include(snapshot);

      // The snapshot stays on the server: the session API does not return it
      const sessionData = await auth.api.getSession({
        headers: new Headers({ cookie: getSessionCookie(enable.headers) }),
      });
      expect(sessionData?.session).not.to.have.any.keys(
        'signInProviderId',
        'signInIdToken',
        'signInSid',
      );

      await auth.api.disableTwoFactor({
        body: { password },
        headers: new Headers({ cookie: getSessionCookie(enable.headers) }),
      });

      const afterDisable = await getSessions();
      expect(afterDisable).to.have.length(1);
      expect(afterDisable[0]?.id).not.to.eql(afterEnable[0]?.id);
      expect(afterDisable[0]).to.include(snapshot);
    });

    test('changing the password and signing out other sessions keeps the snapshot on the new session', async () => {
      const { db } = await createInMemoryDatabase();
      const config = overrideConfig({ auth: { providers: { customs: [provider] } } });
      const { auth } = getAuth({
        db,
        config,
        authEmailsServices: createAuthEmailsServices({
          emailsServices: { name: 'test', sendEmail: async () => {} },
        }),
        eventServices: createEventServices(),
      });
      const snapshot = {
        signInProviderId: 'pocket-id',
        signInIdToken: 'id-token-of-ada',
        signInSid: 'idp-session-a',
      };

      const signUp = await auth.api.signUpEmail({
        body: { email: 'ada@example.com', password: 'StrongPassword123!', name: 'Ada' },
        returnHeaders: true,
      });
      await db.update(sessionsTable).set(snapshot);
      const cookie =
        signUp.headers
          .getSetCookie()
          .find((value) => value.includes('session_token='))
          ?.split(';')[0] ?? '';

      await auth.api.changePassword({
        body: {
          currentPassword: 'StrongPassword123!',
          newPassword: 'AnotherPassword456!',
          revokeOtherSessions: true,
        },
        headers: new Headers({ cookie }),
      });

      const sessions = await db
        .select({
          signInProviderId: sessionsTable.signInProviderId,
          signInIdToken: sessionsTable.signInIdToken,
          signInSid: sessionsTable.signInSid,
        })
        .from(sessionsTable);
      expect(sessions).to.eql([snapshot]);
    });

    test('a replacement session only inherits a snapshot from a session of the same user', async () => {
      const expiresAt = new Date(Date.now() + 60_000);
      const { db } = await createInMemoryDatabase({
        users: [
          { id: 'usr_1', email: 'ada@example.com' },
          { id: 'usr_2', email: 'bob@example.com' },
        ],
        sessions: [
          {
            id: 'auth_ses_1',
            userId: 'usr_1',
            token: 't1',
            expiresAt,
            signInProviderId: 'pocket-id',
            signInIdToken: 'id-token-of-ada',
            signInSid: 'idp-session-a',
          },
          { id: 'auth_ses_2', userId: 'usr_1', token: 't2', expiresAt },
        ],
      });
      const tracker = createSessionReplacementTracker({ db });
      const requestOf = (sessionId: string, userId: string) => ({
        context: { session: { session: { id: sessionId, userId } } },
      });

      expect(
        await tracker.getReplacedSessionSignInSnapshot({
          userId: 'usr_1',
          context: requestOf('auth_ses_1', 'usr_1'),
        }),
      ).to.eql({
        signInProviderId: 'pocket-id',
        signInIdToken: 'id-token-of-ada',
        signInSid: 'idp-session-a',
      });

      // A session created for someone else within a signed-in request gets nothing
      expect(
        await tracker.getReplacedSessionSignInSnapshot({
          userId: 'usr_2',
          context: requestOf('auth_ses_1', 'usr_1'),
        }),
      ).to.eql(null);

      // A deleted session's snapshot is only handed to a replacement for the same user
      const deletingRequest = requestOf('auth_ses_1', 'usr_1');
      tracker.recordDeletedSession({
        session: {
          id: 'auth_ses_1',
          userId: 'usr_1',
          signInProviderId: 'pocket-id',
          signInIdToken: 'id-token-of-ada',
          signInSid: 'idp-session-a',
        },
        context: deletingRequest,
      });
      expect(
        await tracker.getReplacedSessionSignInSnapshot({
          userId: 'usr_2',
          context: deletingRequest,
        }),
      ).to.eql(null);

      // No snapshot from a session without one, or without a signed-in request
      for (const [userId, context] of [
        ['usr_1', requestOf('auth_ses_2', 'usr_1')],
        ['usr_1', { context: {} }],
        ['usr_1', null],
      ] as const) {
        expect(await tracker.getReplacedSessionSignInSnapshot({ userId, context })).to.eql(null);
      }
    });
  });
});
