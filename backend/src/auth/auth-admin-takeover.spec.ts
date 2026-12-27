import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import * as bcrypt from 'bcryptjs';
import * as request from 'supertest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { User } from './schemas/user.schema';

const USER_ID = '64b7f0c2a1d3e4f5a6b7c8d9';
const OTHER_ID = '74b7f0c2a1d3e4f5a6b7c8d9';
const PASSWORD = 'contraseña123';

describe('Acceso de administrador no autorizado', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let user: any;
  let create: jest.Mock;

  const refresh = (refreshToken: unknown, userId: unknown = USER_ID) =>
    request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ userId, refreshToken });

  const login = async (): Promise<{
    accessToken: string;
    refreshToken: string;
  }> => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: user.email, password: PASSWORD })
      .expect(200);
    return res.body.tokens;
  };

  beforeEach(async () => {
    user = {
      _id: USER_ID,
      email: 'admin@example.test',
      name: 'Admin',
      role: 'admin',
      isActive: true,
      password: await bcrypt.hash(PASSWORD, 4),
      refreshToken: null,
      toObject() {
        const { toObject: _toObject, ...plain } = this;
        return plain;
      },
    };
    create = jest.fn(async (data) => ({
      ...data,
      _id: OTHER_ID,
      toObject: () => ({ ...data, _id: OTHER_ID }),
    }));

    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([])],
      controllers: [AuthController],
      providers: [
        AuthService,
        { provide: JwtService, useValue: new JwtService({ secret: 'real' }) },
        {
          provide: getModelToken(User.name),
          useValue: {
            create,
            findOne: async ({ email }: any) =>
              email === user.email ? user : null,
            findById: async (id: string) => (id === USER_ID ? user : null),
            findByIdAndUpdate: async (id: string, update: any) => {
              if (id === USER_ID) Object.assign(user, update);
            },
          },
        },
      ],
    }).compile();

    jwt = module.get(JwtService);
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(() => app.close());

  it('no expone la creación de administradores por HTTP', async () => {
    await request(app.getHttpServer())
      .post('/auth/create-super-admin')
      .send({
        email: 'intruso@example.test',
        password: PASSWORD,
        name: 'Intruso',
        secretKey: 'mi_clave_super_secreta_2024',
      })
      .expect(404);
    expect(create).not.toHaveBeenCalled();
  });

  it('rechaza un refresh token firmado con otra clave', async () => {
    await login();
    const stored = user.refreshToken;
    const forged = new JwtService({ secret: 'attacker' }).sign(
      { sub: USER_ID, email: user.email, role: 'admin' },
      { expiresIn: '7d' },
    );

    await refresh(forged).expect(401);
    expect(user.refreshToken).toBe(stored);
  });

  it('rechaza un refresh token vencido aunque sea el guardado', async () => {
    const { refreshToken } = await login();
    const { exp } = jwt.decode(refreshToken) as { exp: number };
    const now = jest.spyOn(Date, 'now').mockReturnValue((exp + 1) * 1000);
    try {
      await refresh(refreshToken).expect(401);
    } finally {
      now.mockRestore();
    }
  });

  it('rechaza el access token usado como refresh token', async () => {
    const { accessToken } = await login();
    await refresh(accessToken).expect(401);
  });

  it('rechaza un refresh token de otro usuario', async () => {
    const { refreshToken } = await login();
    await refresh(refreshToken, OTHER_ID).expect(401);
  });

  it.each([undefined, null, '', 'no-es-un-jwt', { $ne: null }])(
    'rechaza un refresh token inválido: %j',
    async (value) => {
      await login();
      await refresh(value).expect(401);
    },
  );

  it('rechaza las sesiones guardadas con el hash bcrypt anterior', async () => {
    const { refreshToken } = await login();
    user.refreshToken = await bcrypt.hash(refreshToken, 4);
    await refresh(refreshToken).expect(401);
  });

  it('renueva con el token vigente e invalida el anterior', async () => {
    const { refreshToken } = await login();

    const res = await refresh(refreshToken).expect(201);
    expect(jwt.verify(res.body.accessToken).sub).toBe(USER_ID);
    expect(res.body.refreshToken).not.toBe(refreshToken);

    await refresh(refreshToken).expect(401);
    await refresh(res.body.refreshToken).expect(201);
  });

  it('rechaza la renovación después del logout', async () => {
    const { refreshToken } = await login();
    await app.get(AuthService).logout(USER_ID);
    await refresh(refreshToken).expect(401);
  });
});
