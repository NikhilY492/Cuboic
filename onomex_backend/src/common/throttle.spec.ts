import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { createHttpApp } from '../../test/support/http-app';
import { AppController } from '../app.controller';
import { AppService } from '../app.service';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { UsersService } from '../users/users.service';
import { THROTTLE_OPTIONS, trustProxy } from './throttle';

describe('rate limiting', () => {
  let app: INestApplication;
  beforeEach(async () => {
    app = await createHttpApp(
      [AppController, AuthController],
      [
        AppService,
        { provide: AuthService, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
      [ThrottlerModule.forRoot(THROTTLE_OPTIONS)],
    );
    trustProxy(app);
  });
  afterEach(() => app.close());

  const hit = (method: 'get' | 'post', path: string, ip: string) =>
    request(app.getHttpServer())
      [method](path)
      .set('X-Forwarded-For', ip)
      .then((r) => r.status);

  it('a busy POS is not blocked by normal traffic', async () => {
    for (let i = 0; i < 100; i++) {
      expect(await hit('get', '/', '203.0.113.1')).toBe(200);
    }
  });

  it('login attempts are limited per client, not across all clients', async () => {
    for (let i = 0; i < 10; i++) {
      expect(await hit('post', '/auth/login', '203.0.113.1')).not.toBe(429);
    }
    expect(await hit('post', '/auth/login', '203.0.113.1')).toBe(429);
    expect(await hit('post', '/auth/login', '203.0.113.2')).not.toBe(429);
  });
});
