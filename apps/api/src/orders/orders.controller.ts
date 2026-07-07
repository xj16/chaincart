import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto, LinkChainOrderDto } from './dto';
import { ApiKeyGuard } from '../common/api-key.guard';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @UseGuards(ApiKeyGuard)
  create(@Body() dto: CreateOrderDto) {
    return this.orders.create(dto);
  }

  /** List orders, optionally filtered to one buyer with `?buyer=0x...`. */
  @Get()
  list(@Query('buyer') buyer?: string) {
    return this.orders.findAll({ buyer });
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.orders.findOne(id);
  }

  /** Called by the storefront after the buyer funds the escrow on-chain. */
  @Post(':id/link-chain')
  @UseGuards(ApiKeyGuard)
  link(@Param('id') id: string, @Body() dto: LinkChainOrderDto) {
    return this.orders.linkChainOrder(id, dto);
  }

  @Post(':id/cancel')
  @UseGuards(ApiKeyGuard)
  cancel(@Param('id') id: string) {
    return this.orders.cancel(id);
  }
}
