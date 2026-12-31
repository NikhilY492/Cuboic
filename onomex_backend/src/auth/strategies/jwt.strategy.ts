import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ROLE_DEFAULT_PERMISSIONS, UserRole } from '@onomex/shared';
import { UsersService } from '../../users/users.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(private readonly usersService: UsersService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET as string,
    });
  }

  async validate(payload: any) {
    // Tokens live for 7 days, so deactivation must be checked on every request
    if (!(await this.usersService.isActive(payload.sub))) {
      throw new UnauthorizedException('Account deactivated');
    }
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
