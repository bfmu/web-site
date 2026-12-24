import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import * as request from 'supertest';
import { SettingsService } from '../settings/settings.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { DynamicPassportService } from './services/dynamic-passport.service';
import { GithubStrategy } from './strategies/github.strategy';
import { GoogleStrategy } from './strategies/google.strategy';

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe.each([
  ['google', GoogleStrategy, 'googleLogin'],
  ['github', GithubStrategy, 'githubLogin'],
] as const)('OAuth con %s', (provider, strategyClass, loginMethod) => {
  let app: INestApplication;
  let strategy: any;
  let credentials: any;
  let listeners: Array<(type: string, service: string) => void>;
  const login = jest.fn();

  beforeEach(async () => {
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
    listeners = [];
    credentials = {
      clientID: 'id-1',
      clientSecret: 'secret-1',
      callbackURL: `https://example.test/api/auth/${provider}/callback`,
      source: 'database',
    };
    login.mockReset().mockResolvedValue({
      tokens: { accessToken: 'access', refreshToken: 'refresh' },
    });

    const module = await Test.createTestingModule({
      imports: [PassportModule, ThrottlerModule.forRoot([])],
      controllers: [AuthController],
      providers: [
        GoogleStrategy,
        GithubStrategy,
        DynamicPassportService,
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: AuthService, useValue: { [loginMethod]: login } },
        {
          provide: SettingsService,
          useValue: {
            getOAuthCredentials: async () => credentials,
            onConfigChange: (listener: any) => listeners.push(listener),
          },
        },
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();
    strategy = module.get(strategyClass as any);
    strategy._oauth2.getOAuthAccessToken = (_c: any, _p: any, done: any) =>
      done(null, 'token', 'refresh', {});
    strategy.userProfile = (_token: string, done: any) =>
      done(null, { id: '1', emails: [{ value: 'user@example.test' }] });
  });

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  const start = async (query = '') => {
    const res = await request(app.getHttpServer())
      .get(`/auth/${provider}${query}`)
      .expect(302);
    return new URL(res.headers.location).searchParams;
  };

  it('conserva la marca de prueba durante todo el recorrido y no inicia sesión', async () => {
    const state = (await start('?test=true')).get('state');
    expect(state).toBeTruthy();

    const res = await request(app.getHttpServer())
      .get(`/auth/${provider}/callback`)
      .query({ code: 'code', state })
      .expect(200);

    expect(res.text).toContain('oauth-test-success');
    expect(login).not.toHaveBeenCalled();
  });

  it('informa al panel cuando el proveedor rechaza las credenciales', async () => {
    const state = (await start('?test=true')).get('state');
    strategy._oauth2.getOAuthAccessToken = (_c: any, _p: any, done: any) =>
      done({ statusCode: 401, data: '{"error":"invalid_client"}' });

    const res = await request(app.getHttpServer())
      .get(`/auth/${provider}/callback`)
      .query({ code: 'code', state })
      .expect(200);

    expect(res.text).toContain('oauth-test-error');
    expect(res.text).not.toContain('oauth-test-success');
    expect(login).not.toHaveBeenCalled();
  });

  it('mantiene el login normal con redirección y tokens', async () => {
    expect((await start()).get('state')).toBeNull();

    const res = await request(app.getHttpServer())
      .get(`/auth/${provider}/callback`)
      .query({ code: 'code' })
      .expect(302);

    expect(login).toHaveBeenCalledTimes(1);
    expect(res.headers.location).toContain(
      '/auth/callback?token=access&refresh=refresh',
    );
  });

  it('sigue rechazando un login normal fallido', async () => {
    await request(app.getHttpServer())
      .get(`/auth/${provider}/callback`)
      .query({ error: 'access_denied' })
      .expect(401);
    expect(login).not.toHaveBeenCalled();
  });

  it('aplica la configuración nueva sin reiniciar', async () => {
    expect((await start()).get('client_id')).toBe('id-1');

    credentials = { ...credentials, clientID: 'id-2' };
    listeners.forEach((listener) => listener('oauth', provider));
    await flush();
    expect((await start()).get('client_id')).toBe('id-2');
  });

  it('deja de usar las credenciales al deshabilitar el proveedor', async () => {
    credentials = null;
    listeners.forEach((listener) => listener('oauth', provider));
    await flush();
    expect((await start()).get('client_id')).not.toBe('id-1');
  });
});
