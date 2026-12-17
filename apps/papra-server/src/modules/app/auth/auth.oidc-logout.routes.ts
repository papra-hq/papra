import type { RouteDefinitionContext } from '../server.types';
import { createError } from '../../shared/errors/errors';
import { createLogger } from '../../shared/logger/logger';
import { getSession, getUser } from './auth.models';
import { requireAuthentication } from './auth.middleware';
import {
  createInvalidLogoutTokenError,
  createOidcLogoutServices,
  getEndSessionUrl,
  handleBackchannelLogout,
} from './auth.oidc-logout';

const logger = createLogger({ namespace: 'auth:oidc-logout' });

export function registerOidcLogoutRoutes({ app, db, config }: RouteDefinitionContext) {
  const oidcLogoutServices = createOidcLogoutServices();

  // Called by the client before signing out, while the session still exists
  app.get('/api/oidc/end-session-url', requireAuthentication(), async (context) => {
    const { userId } = getUser({ context });
    const { session } = getSession({ context });

    // API keys have no session, so there is no provider session to end
    if (session?.id === undefined) {
      return context.json({ url: null });
    }

    try {
      const { url } = await getEndSessionUrl({
        db,
        config,
        userId,
        sessionId: session.id,
        oidcLogoutServices,
      });
      return context.json({ url });
    } catch (error) {
      // Signing out of Papra must still work when the provider cannot be reached
      logger.warn({ error }, 'Could not build the OIDC end-session URL');
      return context.json({ url: null });
    }
  });

  // Called by the provider, server to server: the logout token is the authentication
  app.post('/api/oidc/backchannel-logout/:providerId', async (context) => {
    context.header('Cache-Control', 'no-store');

    const provider = config.auth.providers.customs.find(
      ({ providerId, backchannelLogout }) =>
        providerId === context.req.param('providerId') && backchannelLogout === true,
    );

    if (provider === undefined || provider.discoveryUrl === undefined) {
      throw createError({
        message: 'Back-channel logout is not enabled for this provider',
        code: 'auth.oidc.backchannel_logout_not_enabled',
        statusCode: 404,
      });
    }

    const body = await context.req.parseBody();
    const logoutToken = body.logout_token;

    if (typeof logoutToken !== 'string' || logoutToken === '') {
      throw createInvalidLogoutTokenError('The logout_token parameter is missing');
    }

    const { deletedSessionsCount } = await handleBackchannelLogout({
      db,
      provider,
      logoutToken,
      oidcLogoutServices,
    });
    logger.info({ providerId: provider.providerId, deletedSessionsCount }, 'Back-channel logout');

    return context.body(null, 200);
  });
}
