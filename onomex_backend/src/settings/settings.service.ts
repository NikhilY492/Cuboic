import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { UpdateOutletDto } from './dto/update-outlet.dto';

/** The Stripe secret is write-only: clients only learn whether one is saved. */
function redactSettings(settings: any) {
  if (!settings?.paymentSettings) return settings;
  const { stripeSecretKey, ...rest } = settings.paymentSettings;
  return {
    ...settings,
    paymentSettings: { ...rest, hasStripeSecretKey: Boolean(stripeSecretKey) },
  };
}

/** Blank or missing secret keeps the stored one; an explicit null removes it. */
function mergePaymentSettings(stored: any, incoming: Record<string, any>) {
  const { stripeSecretKey, hasStripeSecretKey: _flag, ...rest } = incoming;
  const secret =
    stripeSecretKey === null
      ? undefined
      : stripeSecretKey || stored?.stripeSecretKey;
  return secret ? { ...rest, stripeSecretKey: secret } : rest;
}

@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService) {}

  async getRestaurantSettings(restaurantId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: {
        settings: true,
      },
    });

    if (!restaurant) {
      throw new NotFoundException('Restaurant not found');
    }

    if (!restaurant.settings) {
      // Create default settings if they don't exist
      const newSettings = await this.prisma.restaurantSettings.create({
        data: { restaurantId },
      });
      return { ...restaurant, settings: redactSettings(newSettings) };
    }

    return { ...restaurant, settings: redactSettings(restaurant.settings) };
  }

  async updateRestaurantSettings(restaurantId: string, dto: UpdateSettingsDto) {
    const { basic, config } = dto;

    if (basic) {
      await this.prisma.restaurant.update({
        where: { id: restaurantId },
        data: {
          name: basic.name,
          gstNumber: basic.gstNumber,
          address: basic.address,
          contactNumber: basic.contactNumber,
          email: basic.email,
          currency: basic.currency,
          paymentStrategy: basic.paymentStrategy,
        },
      });
    }

    if (config) {
      let paymentSettings: Record<string, any> | undefined;
      if (config.paymentSettings) {
        const stored = await this.prisma.restaurantSettings.findUnique({
          where: { restaurantId },
          select: { paymentSettings: true },
        });
        paymentSettings = mergePaymentSettings(
          stored?.paymentSettings,
          config.paymentSettings,
        );
      }
      await this.prisma.restaurantSettings.upsert({
        where: { restaurantId },
        create: {
          restaurantId,
          orderSettings: config.orderSettings || {},
          paymentSettings: paymentSettings || {},
          notificationSettings: config.notificationSettings || {},
          themeSettings: config.themeSettings || {},
          integrations: config.integrations || {},
        },
        update: {
          ...(config.orderSettings && { orderSettings: config.orderSettings }),
          ...(paymentSettings && { paymentSettings }),
          ...(config.notificationSettings && {
            notificationSettings: config.notificationSettings,
          }),
          ...(config.themeSettings && { themeSettings: config.themeSettings }),
          ...(config.integrations && { integrations: config.integrations }),
        },
      });
    }

    return this.getRestaurantSettings(restaurantId);
  }

  async getOutlets(restaurantId: string) {
    return this.prisma.outlet.findMany({
      where: { restaurantId },
    });
  }

  async findOutletById(outletId: string) {
    return this.prisma.outlet.findUnique({ where: { id: outletId } });
  }

  async updateOutlet(outletId: string, data: UpdateOutletDto) {
    return this.prisma.outlet.update({
      where: { id: outletId },
      data,
    });
  }
}
