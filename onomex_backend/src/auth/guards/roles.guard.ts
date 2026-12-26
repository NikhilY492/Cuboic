import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { STAFF_EXPANDED_ROLES, UserRole } from '@onomex/shared';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    const { user } = context.switchToHttp().getRequest();

    if (requiredRoles && requiredRoles.length > 0) {
      let allowedRoles = [...requiredRoles];
      if (allowedRoles.includes(UserRole.Staff)) {
        allowedRoles = [...allowedRoles, ...STAFF_EXPANDED_ROLES];
      }

      const roleAllowed = allowedRoles
        .map((r) => r.toLowerCase())
        .includes(user?.role?.toLowerCase());
      if (!roleAllowed) return false;
    }

    if (requiredPermissions && requiredPermissions.length > 0) {
      if (user?.role === UserRole.Admin || user?.role === UserRole.Owner) {
        return true;
      }
      const userPermissions: string[] = Array.isArray(user?.permissions)
        ? user.permissions
        : [];
      return requiredPermissions.every((perm) => userPermissions.includes(perm));
    }

    return true;
  }
}
