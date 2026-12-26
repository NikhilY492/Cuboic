import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ROLE_DEFAULT_PERMISSIONS, UserRole } from '@onomex/shared';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor() {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET as string,
    });
  }

  validate(payload: any) {
    const permissions = Array.isArray(payload.permissions)
      ? payload.permissions
      : (ROLE_DEFAULT_PERMISSIONS[payload.role as UserRole] ?? []);
    return {
      sub: payload.sub,
      userId: payload.userId,
      role: payload.role,
      restaurantId: payload.restaurantId ?? null,
      outletId: payload.outletId ?? null,
      permissions,
    };
  }
}
