import { UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from '../../users/users.service';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy.validate', () => {
  const payload = { sub: 'u1', role: 'Waiter', restaurantId: 'rest-1' };

  async function strategyFor(user: any) {
    process.env.JWT_SECRET ??= 'test-secret';
    const module = await Test.createTestingModule({
      providers: [
        JwtStrategy,
        UsersService,
        {
          provide: PrismaService,
          useValue: { user: { findUnique: () => Promise.resolve(user) } },
        },
      ],
    }).compile();
    return module.get(JwtStrategy);
  }

  it.each([
    ['deactivated', { is_active: false }],
    ['deleted', null],
  ])('rejects a live token when the user was %s', async (_label, user) => {
    const strategy = await strategyFor(user);
    await expect((async () => strategy.validate(payload))()).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('accepts an active user', async () => {
    const strategy = await strategyFor({ is_active: true });
    expect(await strategy.validate(payload)).toMatchObject({
      sub: 'u1',
      restaurantId: 'rest-1',
    });
  });
});
