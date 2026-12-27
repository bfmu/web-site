import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection } from 'mongoose';
import * as request from 'supertest';
import { AppModule } from './../src/app.module';

describe('API (e2e)', () => {
  let app: INestApplication;
  let connection: Connection;

  const admin = {
    email: 'admin@example.com',
    password: 'e2e-password',
    name: 'Admin',
  };
  const post = {
    slug: 'hello-e2e',
    title: 'Hello e2e',
    content: 'Post content',
    published: '2026-01-01',
    draft: false,
  };

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    connection = moduleFixture.get<Connection>(getConnectionToken());
    await connection.dropDatabase();

    // Mirrors the global setup in main.ts
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    try {
      await connection?.dropDatabase();
    } finally {
      // Always close the app, otherwise Jest hangs on open handles
      await app?.close();
    }
  });

  it('GET /api/health reports ok', () =>
    request(app.getHttpServer())
      .get('/api/health')
      .expect(200, { status: 'ok' }));

  it('rejects creating a post without a token', () =>
    request(app.getHttpServer()).post('/api/blog').send(post).expect(401));

  it('makes only the first registered user an admin', async () => {
    const first = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send(admin)
      .expect(201);
    expect(first.body.user.role).toBe('admin');
    expect(first.body.user.password).toBeUndefined();

    const second = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ ...admin, email: 'user@example.com' })
      .expect(201);
    expect(second.body.user.role).toBe('user');

    await request(app.getHttpServer())
      .post('/api/blog')
      .set('Authorization', `Bearer ${second.body.tokens.accessToken}`)
      .send(post)
      .expect(403);
  });

  it('rejects a wrong password', () =>
    request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: admin.email, password: 'wrong-password' })
      .expect(401));

  it('lets an admin log in and publish a post anyone can find', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: admin.email, password: admin.password })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/blog')
      .set('Authorization', `Bearer ${login.body.tokens.accessToken}`)
      .send(post)
      .expect(201);

    const found = await request(app.getHttpServer())
      .get('/api/blog')
      .query({ search: 'hello' })
      .expect(200);
    expect(JSON.stringify(found.body)).toContain(post.slug);
  });
});
