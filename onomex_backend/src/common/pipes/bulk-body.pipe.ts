import { ParseArrayPipe, Type } from '@nestjs/common';

/** The global ValidationPipe cannot see array element types, so check them here. */
export const bulkBody = (items: Type) =>
  new ParseArrayPipe({ items, whitelist: true, forbidNonWhitelisted: true });
