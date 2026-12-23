import type { JWTVerifyGetKey } from 'jose';
import type { Config } from '../../config/config.types';
import type { Database } from '../database/database.types';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import { getClientBaseUrl } from '../../config/config.models';
import { createError } from '../../shared/errors/errors';
import { accountsTable, sessionsTable } from './auth.tables';

// OpenID Connect RP-Initiated Logout 1.0 and Back-Channel Logout 1.0 for custom OIDC providers

type CustomProvider = Config['auth']['providers']['customs'][number];

export type ProviderMetadata = {
  issuer: string;
  jwks_uri?: string;
  end_session_endpoint?: string;
};

export type OidcLogoutServices = {
  getProviderMetadata: (args: { provider: CustomProvider }) => Promise<ProviderMetadata>;
  getKeySet: (args: { provider: CustomProvider; metadata: ProviderMetadata }) => JWTVerifyGetKey;
};

const backchannelLogoutEvent = 'http://schemas.openid.net/event/backchannel-logout';

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The provider session ID of an ID token Papra just received from the provider's token endpoint
function getSessionIdOfIdToken({ idToken }: { idToken: string | null }): string | null {
  if (idToken === null) {
    return null;
  }

  try {
    const { sid } = decodeJwt(idToken);
    return typeof sid === 'string' && sid !== '' ? sid : null;
  } catch {
    return null;
  }
}

export const createInvalidLogoutTokenError = (message: string) =>
  createError({
    message,
    code: 'auth.oidc.invalid_logout_token',
    statusCode: 400,
  });

export function createOidcLogoutServices({
  fetch: fetchFn = fetch,
}: { fetch?: typeof fetch } = {}): OidcLogoutServices {
  const metadataByUrl = new Map<string, Promise<ProviderMetadata>>();
  const keySetsByUrl = new Map<string, JWTVerifyGetKey>();

  return {
    getProviderMetadata: async ({ provider }) => {
      const { discoveryUrl } = provider;

      if (discoveryUrl === undefined) {
        throw new Error(`Provider ${provider.providerId} has no discoveryUrl`);
      }

      let metadata = metadataByUrl.get(discoveryUrl);

      if (metadata === undefined) {
        metadata = (async () => {
          const response = await fetchFn(discoveryUrl, { signal: AbortSignal.timeout(10_000) });

          if (!response.ok) {
            throw new Error(
              `OIDC discovery for ${provider.providerId} failed with status ${response.status}`,
            );
          }

          const body = (await response.json()) as Partial<ProviderMetadata>;

          if (typeof body.issuer !== 'string') {
            throw new TypeError(`OIDC discovery for ${provider.providerId} returned no issuer`);
          }

          return body as ProviderMetadata;
        })();

        // A failed discovery is retried on the next call
        metadata.catch(() => metadataByUrl.delete(discoveryUrl));
        metadataByUrl.set(discoveryUrl, metadata);
      }

      return metadata;
    },

    getKeySet: ({ provider, metadata }) => {
      if (metadata.jwks_uri === undefined) {
        throw new Error(`Provider ${provider.providerId} publishes no jwks_uri`);
      }

      let keySet = keySetsByUrl.get(metadata.jwks_uri);

      if (keySet === undefined) {
        keySet = createRemoteJWKSet(new URL(metadata.jwks_uri));
        keySetsByUrl.set(metadata.jwks_uri, keySet);
      }

      return keySet;
    },
  };
}

// What a new session keeps from its sign-in, so a later sign-in elsewhere cannot change its logout
// Better Auth runs a sign-in callback's account write and session creation under one endpoint context object,
// so the ID token is keyed by that object: a concurrent sign-in to the same account cannot swap it
export function createSignInSnapshotRecorder({ config }: { config: Config }) {
  const idTokensByRequest = new WeakMap<object, string>();

  return {
    // Called when Better Auth creates or updates an account with the tokens of the current callback
    recordAccountTokens: ({
      account,
      context,
    }: {
      account: { idToken?: unknown };
      context: unknown;
    }) => {
      if (isJsonObject(context) && typeof account.idToken === 'string') {
        idTokensByRequest.set(context, account.idToken);
      }
    },

    // Called when Better Auth creates the session of the current request
    takeSessionSignInSnapshot: ({
      context,
    }: {
      context: unknown;
    }): {
      signInProviderId: string;
      signInIdToken: string | null;
      signInSid: string | null;
    } | null => {
      if (!isJsonObject(context)) {
        return null;
      }

      const params = isJsonObject(context.params) ? context.params : {};
      const provider = config.auth.providers.customs.find(
        (custom) => custom.providerId === params.providerId,
      );

      const signInIdToken = idTokensByRequest.get(context) ?? null;
      idTokensByRequest.delete(context);

      if (provider === undefined) {
        return null;
      }

      return {
        signInProviderId: provider.providerId,
        signInIdToken,
        signInSid: getSessionIdOfIdToken({ idToken: signInIdToken }),
      };
    },
  };
}

// Where to send the browser after sign-out so the provider session ends too, or null
export async function getEndSessionUrl({
  db,
  config,
  userId,
  sessionId,
  oidcLogoutServices,
}: {
  db: Database;
  config: Config;
  userId: string;
  sessionId: string;
  oidcLogoutServices: OidcLogoutServices;
}): Promise<{ url: string | null }> {
  // The provider and ID token of this session's sign-in: another browser's sign-in must not change them
  const [session] = await db
    .select({
      signInProviderId: sessionsTable.signInProviderId,
      signInIdToken: sessionsTable.signInIdToken,
    })
    .from(sessionsTable)
    .where(and(eq(sessionsTable.id, sessionId), eq(sessionsTable.userId, userId)));

  const provider = config.auth.providers.customs.find(
    ({ providerId, endSessionOnSignOut, discoveryUrl }) =>
      providerId === session?.signInProviderId &&
      endSessionOnSignOut === true &&
      discoveryUrl !== undefined,
  );

  const idToken = session?.signInIdToken;

  if (provider === undefined || idToken == null) {
    return { url: null };
  }

  const { end_session_endpoint: endSessionEndpoint } = await oidcLogoutServices.getProviderMetadata(
    { provider },
  );

  if (endSessionEndpoint === undefined) {
    return { url: null };
  }

  const { clientBaseUrl } = getClientBaseUrl({ config });
  const url = new URL(endSessionEndpoint);
  url.searchParams.set('id_token_hint', idToken);
  url.searchParams.set('client_id', provider.clientId);
  url.searchParams.set('post_logout_redirect_uri', new URL('/login', clientBaseUrl).toString());

  return { url: url.toString() };
}

// Verifies a logout token and deletes the Papra sessions it names:
// with a sid only the sessions signed in through that provider session, otherwise every session of the subject's user
export async function handleBackchannelLogout({
  db,
  provider,
  logoutToken,
  oidcLogoutServices,
}: {
  db: Database;
  provider: CustomProvider;
  logoutToken: string;
  oidcLogoutServices: OidcLogoutServices;
}): Promise<{ deletedSessionsCount: number }> {
  const metadata = await oidcLogoutServices.getProviderMetadata({ provider });

  const { payload } = await jwtVerify(
    logoutToken,
    oidcLogoutServices.getKeySet({ provider, metadata }),
    {
      issuer: metadata.issuer,
      audience: provider.clientId,
      requiredClaims: ['iat', 'exp', 'jti'],
      maxTokenAge: '5 minutes',
    },
  ).catch(() => {
    throw createInvalidLogoutTokenError('The logout token could not be verified');
  });

  // An ID token is signed by the same key: the event and the missing nonce tell them apart
  const { events, nonce, sub, sid, jti } = payload as {
    events?: Record<string, unknown>;
    nonce?: unknown;
    sub?: unknown;
    sid?: unknown;
    jti?: unknown;
  };

  if (!isJsonObject(events?.[backchannelLogoutEvent]) || nonce !== undefined) {
    throw createInvalidLogoutTokenError('The token is not a logout token');
  }

  if (typeof jti !== 'string' || jti === '') {
    throw createInvalidLogoutTokenError('The logout token has no valid jti');
  }

  if (sub !== undefined && (typeof sub !== 'string' || sub === '')) {
    throw createInvalidLogoutTokenError('The logout token has an invalid subject');
  }

  if (sid !== undefined && (typeof sid !== 'string' || sid === '')) {
    throw createInvalidLogoutTokenError('The logout token has an invalid sid');
  }

  if (sub === undefined && sid === undefined) {
    throw createInvalidLogoutTokenError('The logout token has neither a subject nor a sid');
  }

  const userIds =
    sub === undefined
      ? []
      : (
          await db
            .select({ userId: accountsTable.userId })
            .from(accountsTable)
            .where(
              and(
                eq(accountsTable.providerId, provider.providerId),
                eq(accountsTable.accountId, sub),
              ),
            )
        )
          .map(({ userId }) => userId)
          .filter((userId): userId is string => userId !== null);

  const sessionsToDelete =
    sid === undefined
      ? inArray(sessionsTable.userId, userIds)
      : and(
          eq(sessionsTable.signInProviderId, provider.providerId),
          or(
            eq(sessionsTable.signInSid, sid),
            // Sessions with no known sid (signed in before Papra kept it, or the ID token had none) fall back to the subject
            and(isNull(sessionsTable.signInSid), inArray(sessionsTable.userId, userIds)),
          ),
        );

  const deleted = await db
    .delete(sessionsTable)
    .where(sessionsToDelete)
    .returning({ id: sessionsTable.id });

  return { deletedSessionsCount: deleted.length };
}
