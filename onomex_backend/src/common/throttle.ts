import { INestApplication } from '@nestjs/common';

/** Per client IP. A whole restaurant shares one IP, so this must stay generous. */
export const THROTTLE_OPTIONS = [{ ttl: 60_000, limit: 300 }];

/** Password guessing. */
export const LOGIN_THROTTLE = { default: { ttl: 60_000, limit: 10 } };

/** Public endpoints that reveal whether a phone number is registered. */
export const CUSTOMER_LOOKUP_THROTTLE = { default: { ttl: 60_000, limit: 30 } };

/**
 * Take the client IP from X-Forwarded-For, but only when the request arrives
 * from nginx on this host or the Docker network.
 */
export function trustProxy(app: INestApplication) {
  app
    .getHttpAdapter()
    .getInstance()
    .set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']);
}
