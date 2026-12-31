import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  Provider,
  Type,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtAuthGuard } from '../../src/auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../src/auth/guards/optional-jwt-auth.guard';

const TEST_USER_HEADER = 'x-test-user';

/** Header that authenticates a request as `user` (decoded JWT shape). */
export const as = (user: Record<string, unknown>) => ({
  [TEST_USER_HEADER]: JSON.stringify(user),
});

class FakeAuthGuard implements CanActivate {
  constructor(private readonly required: boolean) {}
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const raw = req.headers[TEST_USER_HEADER];
    if (raw) req.user = JSON.parse(raw);
    else if (this.required) throw new UnauthorizedException();
    return true;
  }
}

/** Boots controllers behind the production validation pipe and real RolesGuard. */
export async function createHttpApp(
  controllers: Type[],
  providers: Provider[],
  imports: any[] = [],
): Promise<INestApplication> {
  const module = await Test.createTestingModule({
    imports,
    controllers,
    providers,
  })
    .overrideGuard(JwtAuthGuard)
    .useValue(new FakeAuthGuard(true))
    .overrideGuard(OptionalJwtAuthGuard)
    .useValue(new FakeAuthGuard(false))
    .compile();
  const app = module.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  await app.init();
  return app;
}
