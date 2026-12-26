import { ForbiddenException } from '@nestjs/common';
import {
  Permission,
  ROLE_DEFAULT_PERMISSIONS,
  UserRole,
} from '@onomex/shared';

export interface AuthenticatedUser {
  sub: string;
  userId: string;
  role: UserRole | string;
  restaurantId?: string | null;
  outletId?: string | null;
  permissions?: string[];
}

export function resolveEffectivePermissions(user: {
  role: string;
  customRole?: { permissions?: unknown } | null;
}): string[] {
  if (user.role === UserRole.Admin || user.role === UserRole.Owner) {
    return Object.values(Permission);
  }
  const custom = user.customRole?.permissions;
  if (Array.isArray(custom)) {
    return custom.filter((p): p is string => typeof p === 'string');
  }
  return ROLE_DEFAULT_PERMISSIONS[user.role as UserRole] ?? [];
}

export function assertTenantAccess(
  user: AuthenticatedUser | undefined,
  targetRestaurantId?: string | null,
): void {
  if (!user) {
    throw new ForbiddenException('Authentication required');
  }
  if (user.role === UserRole.Admin) return;
  if (!user.restaurantId) {
    throw new ForbiddenException('No restaurant assigned to user');
  }
  if (targetRestaurantId && user.restaurantId !== targetRestaurantId) {
    throw new ForbiddenException('Cross-restaurant access denied');
  }
}

export function resolveTenantRestaurantId(
  user: AuthenticatedUser | undefined,
  requestedRestaurantId?: string | null,
): string {
  assertTenantAccess(user, requestedRestaurantId);
  if (user!.role === UserRole.Admin) {
    const resolved = requestedRestaurantId ?? user!.restaurantId;
    if (!resolved) {
      throw new ForbiddenException('restaurantId is required');
    }
    return resolved;
  }
  return user!.restaurantId!;
}

export function assertOutletAccess(
  user: AuthenticatedUser | undefined,
  targetOutletId?: string | null,
): void {
  if (!user) throw new ForbiddenException('Authentication required');
  if (user.role === UserRole.Admin || user.role === UserRole.Owner) return;
  if (user.outletId && targetOutletId && user.outletId !== targetOutletId) {
    throw new ForbiddenException('Cross-outlet access denied');
  }
}

export function resolveEffectiveOutletId(
  user: AuthenticatedUser | undefined,
  requestedOutletId?: string | null,
): string | undefined {
  assertOutletAccess(user, requestedOutletId);
  return requestedOutletId ?? user?.outletId ?? undefined;
}
