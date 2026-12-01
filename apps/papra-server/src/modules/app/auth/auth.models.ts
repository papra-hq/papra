import type { ApiKey, ApiKeyPermissions } from '../../api-keys/api-keys.types';
import type { Config } from '../../config/config.types';
import type { Context } from '../server.types';
import type { Session } from './auth.types';
import { getClientBaseUrl } from '../../config/config.models';
import { createError } from '../../shared/errors/errors';
import { isNil, isNilOrEmptyString, isString, uniq } from '../../shared/utils';

export function getUser({ context }: { context: Context }) {
  const userId = context.get('userId');

  if (isNil(userId)) {
    // This should never happen as getUser is called in authenticated routes
    // just for proper type safety
    throw createError({
      message: 'User not found in context',
      code: 'users.not_found',
      statusCode: 403,
      isInternal: true,
    });
  }

  return {
    userId,
  };
}

export function getSession({ context }: { context: Context }) {
  const session = context.get('session');

  return { session };
}

export function getTrustedOrigins({ config }: { config: Config }) {
  const { clientBaseUrl } = getClientBaseUrl({ config });
  const { trustedOrigins, trustedAppSchemes } = config.server;

  return {
    trustedOrigins: uniq([clientBaseUrl, ...trustedOrigins, ...trustedAppSchemes]),
  };
}

export function isAuthenticationValid({
  session,
  apiKey,
  requiredApiKeyPermissions,
  authType,
}: {
  session?: Session | null | undefined;
  apiKey?: ApiKey | null | undefined;
  requiredApiKeyPermissions?: ApiKeyPermissions[];
  authType: 'api-key' | 'session' | null;
}): boolean {
  if (!authType) {
    return false;
  }

  if (session && authType !== 'session') {
    return false;
  }

  if (apiKey && authType !== 'api-key') {
    return false;
  }

  if (authType === 'api-key') {
    if (!apiKey) {
      return false;
    }

    if (!requiredApiKeyPermissions) {
      return false;
    }

    const allPermissionsMatch = requiredApiKeyPermissions.every((permission) =>
      apiKey.permissions.includes(permission),
    );

    return allPermissionsMatch;
  }

  if (authType === 'session' && session) {
    return true;
  }

  return false;
}

export function isEmailDomainAllowed({
  email,
  allowedEmailDomains,
  forbiddenEmailDomains,
}: {
  email: string;
  allowedEmailDomains?: Set<string>;
  forbiddenEmailDomains?: Set<string>;
}): boolean {
  if (!forbiddenEmailDomains?.size && !allowedEmailDomains?.size) {
    return true;
  }

  const emailDomain = email.split('@').at(1)?.trim().toLowerCase();

  if (isNilOrEmptyString(emailDomain)) {
    return false;
  }

  if (forbiddenEmailDomains?.has(emailDomain)) {
    return false;
  }

  return !allowedEmailDomains?.size || allowedEmailDomains.has(emailDomain);
}

// Better Auth rejects users without a name, but some OIDC providers don't return the `name` claim
// (e.g. Synology SSO Server, Stalwart), so we fall back to the preferred username, then to the email address
export function getOAuthProfileName({
  profile,
}: {
  profile: Record<string, unknown>;
}): string | undefined {
  return [profile.name, profile.preferred_username, profile.email]
    .filter(isString)
    .find((value) => value.trim().length > 0);
}
