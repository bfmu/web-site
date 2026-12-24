import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * El proveedor devuelve `state` sin cambios en el callback. Es la única forma
 * de saber que ese callback pertenece a una prueba y no a un login.
 */
const OAUTH_TEST_STATE = 'oauth-test';

export const isOAuthTestCallback = (req: any): boolean =>
  req.query?.state === OAUTH_TEST_STATE;

const createOAuthGuard = (provider: 'google' | 'github') => {
  @Injectable()
  class OAuthGuard extends AuthGuard(provider) {
    getAuthenticateOptions(context: ExecutionContext) {
      const req = context.switchToHttp().getRequest();
      return req.query?.test === 'true' ? { state: OAUTH_TEST_STATE } : {};
    }

    handleRequest(
      err: any,
      user: any,
      info: any,
      context: ExecutionContext,
      status?: any,
    ) {
      const req = context.switchToHttp().getRequest();

      // En una prueba, el error se muestra en el panel en lugar de responder 401/500
      if (isOAuthTestCallback(req) && (err || !user)) {
        req.oauthTestError =
          req.query.error === 'access_denied'
            ? 'Autorización cancelada'
            : 'El proveedor rechazó las credenciales. Revisa el Client ID, el Client Secret y la URL de callback.';
        return null;
      }

      return super.handleRequest(err, user, info, context, status);
    }
  }

  return OAuthGuard;
};

export const GoogleAuthGuard = createOAuthGuard('google');
export const GithubAuthGuard = createOAuthGuard('github');
