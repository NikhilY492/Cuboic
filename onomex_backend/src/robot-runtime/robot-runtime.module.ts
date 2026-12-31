import { Module, forwardRef } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { RobotRuntimeGateway } from './robot-runtime.gateway';
import { RobotRuntimeService } from './robot-runtime.service';
import { RobotsModule } from '../robots/robots.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { DeliveriesModule } from '../deliveries/deliveries.module';
import { OrdersModule } from '../orders/orders.module';
import { EventsModule } from '../events/events.module';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [
    forwardRef(() => RobotsModule),
    TelemetryModule,
    DeliveriesModule,
    OrdersModule,
    EventsModule,
    AuthModule,
    UsersModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
      }),
    }),
  ],
  providers: [RobotRuntimeGateway, RobotRuntimeService],
  exports: [RobotRuntimeService],
})
export class RobotRuntimeModule {}
