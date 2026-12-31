import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePrinterDto } from './dto/create-printer.dto';
import { UpdatePrinterDto } from './dto/update-printer.dto';
import { OnEvent } from '@nestjs/event-emitter';
import * as net from 'net';

@Injectable()
export class PrintersService {
  private readonly logger = new Logger(PrintersService.name);

  constructor(private prisma: PrismaService) {}

  async create(createPrinterDto: CreatePrinterDto) {
    return this.prisma.printer.create({
      data: createPrinterDto,
    });
  }

  async findAll(restaurantId: string, outletId?: string) {
    if (!restaurantId) {
      throw new BadRequestException('restaurantId is required');
    }
    return this.prisma.printer.findMany({
      where: {
        restaurantId,
        ...(outletId ? { OR: [{ outletId }, { outletId: null }] } : {}),
      },
    });
  }

  async findOne(id: string) {
    const printer = await this.prisma.printer.findUnique({ where: { id } });
    if (!printer) throw new NotFoundException('Printer not found');
    return printer;
  }

  async findOrder(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, restaurantId: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async update(id: string, updatePrinterDto: UpdatePrinterDto) {
    return this.prisma.printer.update({
      where: { id },
      data: updatePrinterDto,
    });
  }

  async remove(id: string) {
    return this.prisma.printer.delete({
      where: { id },
    });
  }

  async markOrderPrinted(
    orderId: string,
    printType: 'KOT' | 'RECEIPT',
  ) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (printType === 'KOT') {
      return this.prisma.order.update({
        where: { id: orderId },
        data: { kotPrinted: true, kotPrintedAt: new Date() },
      });
    }
    return this.prisma.order.update({
      where: { id: orderId },
      data: { receiptPrinted: true, receiptPrintedAt: new Date() },
    });
  }

  async testPrint(id: string) {
    const printer = await this.findOne(id);
    if (!printer.isEnabled) {
      throw new BadRequestException('Printer is disabled');
    }
    if (printer.connectionType !== 'LAN' || !printer.ipAddress) {
      throw new BadRequestException(
        'Only LAN printers with IP address are supported for direct server printing; USB printers print via Desktop POS.',
      );
    }

    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: printer.restaurantId },
    });

    const commands = [
      '\x1b\x40',
      '\x1b\x61\x01',
      '\x1d\x21\x11',
      restaurant?.name || 'Restaurant',
      '\n',
      '\x1d\x21\x00',
      '\x1b\x45\x01',
      'TEST PRINT',
      '\n',
      '\x1b\x45\x00',
      'Printer: ',
      printer.name,
      '\n',
      'Time: ',
      new Date().toLocaleString(),
      '\n\n\n\n',
      '\x1d\x56\x00',
    ].join('');

    return this.sendToPrinter(printer, commands, 'TEST');
  }

  /**
   * ADR 0002: Receipts are printed only on payment settlement (not order.created).
   */
  @OnEvent('order.settled', { async: true })
  async handleOrderSettled(order: any) {
    this.logger.log(`Handling order.settled event for order ${order.id}`);
    if (order.receiptPrinted) {
      this.logger.log(`Receipt already printed for order ${order.id}`);
      return;
    }
    await this.printBillReceiptCommand(order);
  }

  @OnEvent('order.preparing', { async: true })
  async handleOrderPreparing(order: any) {
    this.logger.log(`Handling order.preparing event for order ${order.id}`);
    if (order.kotPrinted) {
      this.logger.log(`KOT already printed for order ${order.id}`);
      return;
    }
    await this.printKotCommand(order, false);
  }

  async reprintKot(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { orderItems: true, table: true, restaurant: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    return this.printKotCommand(order, true);
  }

  private getOrderItemsList(order: any): any[] {
    if (Array.isArray(order.items) && order.items.length > 0) return order.items;
    if (Array.isArray(order.orderItems)) return order.orderItems;
    return [];
  }

  private async printBillReceiptCommand(order: any) {
    const printers = await this.prisma.printer.findMany({
      where: {
        restaurantId: order.restaurantId,
        ...(order.outletId
          ? { OR: [{ outletId: order.outletId }, { outletId: null }] }
          : {}),
        type: 'BILL',
        isEnabled: true,
        connectionType: 'LAN',
        ipAddress: { not: null },
      },
    });

    if (printers.length === 0) return;

    const restaurant =
      order.restaurant ||
      (await this.prisma.restaurant.findUnique({
        where: { id: order.restaurantId },
      }));

    let tableStr = 'Takeaway';
    if (order.tableId) {
      const table =
        order.table ||
        (await this.prisma.table.findUnique({ where: { id: order.tableId } }));
      if (table) tableStr = `Table ${table.table_number}`;
    }

    const orderNumber = order.id.slice(-8).toUpperCase();
    const items = this.getOrderItemsList(order);
    let itemsStr = '';
    for (const item of items) {
      const totalItem = ((item.quantity || 1) * (item.unitPrice || 0)).toFixed(2);
      itemsStr += `${(item.quantity || 1).toString().padEnd(3)} ${(item.name || '').substring(0, 18).padEnd(19)} ${totalItem.padStart(8)}\n`;
    }

    const template = [
      '\x1b\x40',
      '\x1b\x61\x01',
      '\x1d\x21\x11',
      restaurant?.name || 'RECEIPT',
      '\n',
      '\x1d\x21\x00',
      restaurant?.address ? `${restaurant.address}\n` : '',
      restaurant?.contactNumber ? `Tel: ${restaurant.contactNumber}\n` : '',
      '================================\n',
      'TAX INVOICE / RECEIPT\n',
      '--------------------------------\n',
      '\x1b\x61\x00',
      `Order: #${orderNumber}\n`,
      `Type:  ${tableStr}\n`,
      `Date:  ${new Date().toLocaleString()}\n`,
      '--------------------------------\n',
      'Qty Item                Price\n',
      '--------------------------------\n',
      itemsStr,
      '--------------------------------\n',
      `Subtotal:          Rs.${(order.subtotal || 0).toFixed(2)}\n`,
      order.tax ? `Tax:               Rs.${(order.tax || 0).toFixed(2)}\n` : '',
      '\x1b\x45\x01',
      `TOTAL:             Rs.${(order.total || 0).toFixed(2)}\n`,
      '\x1b\x45\x00',
      '--------------------------------\n',
      `Payment: ${order.payment?.method || 'Cash'} [${(order.payment?.status || 'PAID').toUpperCase()}]\n`,
      order.notes ? `Notes: ${order.notes}\n` : '',
      '================================\n',
      '\x1b\x61\x01',
      'Thank you! Visit again.\n\n\n\n',
      '\x1d\x56\x00',
    ].join('');

    let allSuccess = true;
    for (const printer of printers) {
      try {
        await this.sendToPrinter(printer, template, 'RECEIPT', order.id);
      } catch (e: any) {
        allSuccess = false;
        this.logger.error(
          `Failed to print Bill Receipt on printer ${printer.name}: ${e.message}`,
        );
      }
    }

    if (allSuccess) {
      await this.prisma.order.update({
        where: { id: order.id },
        data: { receiptPrinted: true, receiptPrintedAt: new Date() },
      });
    }
  }

  private async printKotCommand(order: any, isReprint: boolean) {
    const printers = await this.prisma.printer.findMany({
      where: {
        restaurantId: order.restaurantId,
        ...(order.outletId
          ? { OR: [{ outletId: order.outletId }, { outletId: null }] }
          : {}),
        type: 'KITCHEN',
        isEnabled: true,
        connectionType: 'LAN',
        ipAddress: { not: null },
      },
    });

    if (printers.length === 0) {
      this.logger.warn(
        `No active LAN KOT printers found for restaurant ${order.restaurantId}`,
      );
      return;
    }

    const restaurant =
      order.restaurant ||
      (await this.prisma.restaurant.findUnique({
        where: { id: order.restaurantId },
      }));

    let tableStr = 'Takeaway';
    if (order.tableId) {
      const table =
        order.table ||
        (await this.prisma.table.findUnique({ where: { id: order.tableId } }));
      if (table) tableStr = table.table_number;
    }

    const orderNumber = order.id.slice(-8).toUpperCase();

    const header = [
      '\x1b\x40',
      '\x1b\x61\x01',
      '\x1d\x21\x11',
      isReprint ? '** REPRINT KOT **\n' : '** KOT **\n',
      '\x1d\x21\x00',
      '\x1b\x45\x01',
      restaurant?.name || 'Restaurant',
      '\n',
      '\x1b\x45\x00',
      '\x1b\x61\x00',
      '--------------------------------\n',
      `Order: #${orderNumber}\n`,
      `Table: ${tableStr}\n`,
      `Time:  ${new Date().toLocaleString()}\n`,
      '--------------------------------\n',
      '\x1b\x45\x01',
      'Qty  Item\n',
      '\x1b\x45\x00',
      '--------------------------------\n',
    ].join('');

    let itemsStr = '';
    const items = this.getOrderItemsList(order);
    for (const item of items) {
      itemsStr += `${(item.quantity || 1).toString().padEnd(4)} ${(item.name || '').substring(0, 27)}\n`;
    }

    let notesStr = '';
    if (order.notes) {
      notesStr = `\nNotes:\n${order.notes}\n`;
    }

    const footer = ['--------------------------------\n\n\n\n', '\x1d\x56\x00'].join('');
    const template = header + itemsStr + notesStr + footer;

    let allSuccess = true;
    for (const printer of printers) {
      try {
        await this.sendToPrinter(printer, template, 'KOT', order.id);
      } catch (e: any) {
        allSuccess = false;
        this.logger.error(
          `Failed to print KOT on printer ${printer.name}: ${e.message}`,
        );
      }
    }

    if (allSuccess && !isReprint) {
      await this.prisma.order.update({
        where: { id: order.id },
        data: { kotPrinted: true, kotPrintedAt: new Date() },
      });
    }

    return { success: allSuccess };
  }

  private sendToPrinter(
    printer: any,
    data: string,
    printType: string,
    orderId?: string,
  ): Promise<any> {
    return new Promise((resolve, reject) => {
      const client = new net.Socket();
      client.setTimeout(5000);

      const logAttempt = async (success: boolean, errorMsg?: string) => {
        try {
          await this.prisma.printLog.create({
            data: {
              restaurantId: printer.restaurantId,
              outletId: printer.outletId ?? null,
              printerId: printer.id,
              orderId,
              printType,
              success,
              errorMessage: errorMsg,
            },
          });
        } catch (dbErr: any) {
          this.logger.error(`Failed to create PrintLog: ${dbErr.message}`);
        }
      };

      client.connect(printer.port || 9100, printer.ipAddress, () => {
        client.write(Buffer.from(data, 'binary'), async (err) => {
          if (err) {
            await logAttempt(false, err.message);
            client.destroy();
            return reject(err);
          }
          await logAttempt(true);
          client.end();
          resolve({
            success: true,
            message: 'Print command sent successfully',
          });
        });
      });

      client.on('error', async (err) => {
        await logAttempt(false, err.message);
        client.destroy();
        reject(err);
      });

      client.on('timeout', async () => {
        await logAttempt(false, 'Connection timeout');
        client.destroy();
        reject(new Error('Printer connection timeout'));
      });
    });
  }
}
