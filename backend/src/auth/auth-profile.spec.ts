import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { model } from 'mongoose';
import * as request from 'supertest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { User, UserSchema } from './schemas/user.schema';

const UserModel = model('ProfileSpecUser', UserSchema);

describe('Perfil del usuario autenticado', () => {
  let app: INestApplication;
  let user: any;

  const createUser = (data: object = {}) => {
    user = new UserModel({
      email: 'ana@example.test',
      name: 'Ana',
      role: 'editor',
      avatar: '/uploads/avatars/ana.png',
      password: 'hash-de-password',
      refreshToken: 'hash-de-refresh',
      ...data,
    });
    jest.spyOn(user, 'save').mockResolvedValue(user);
  };

  beforeEach(async () => {
    createUser();
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([])],
      controllers: [AuthController],
      providers: [
        AuthService,
        { provide: JwtService, useValue: {} },
        {
          provide: getModelToken(User.name),
          useValue: { findById: async () => user },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          context.switchToHttp().getRequest().user = user;
          return true;
        },
      })
      .compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterEach(() => app.close());

  describe.each([
    ['GET', () => request(app.getHttpServer()).get('/auth/profile')],
    [
      'PATCH',
      () =>
        request(app.getHttpServer()).patch('/auth/profile').send({
          name: 'Ana',
        }),
    ],
  ] as const)('%s /auth/profile', (_method, send) => {
    it('no devuelve los hashes de contraseña ni de refresh token', async () => {
      const { body, text } = await send().expect(200);
      expect(body).not.toHaveProperty('password');
      expect(body).not.toHaveProperty('refreshToken');
      expect(text).not.toContain('hash-de-');
    });

    it('conserva los datos del perfil', async () => {
      const { body } = await send().expect(200);
      expect(body).toMatchObject({
        _id: user._id.toString(),
        email: 'ana@example.test',
        name: 'Ana',
        role: 'editor',
        avatar: '/uploads/avatars/ana.png',
        provider: 'local',
        isActive: true,
      });
    });

    it('indica si el usuario tiene contraseña', async () => {
      const withPassword = await send().expect(200);
      expect(withPassword.body.hasPassword).toBe(true);

      createUser({ provider: 'google', password: undefined });
      const withoutPassword = await send().expect(200);
      expect(withoutPassword.body.hasPassword).toBe(false);
    });
  });
});
