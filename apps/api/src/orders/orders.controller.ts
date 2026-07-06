import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto, LinkChainOrderDto } from './dto';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  create(@Body() dto: CreateOrderDto) {
    return this.orders.create(dto);
  }

  @Get()
  list() {
    return this.orders.findAll();
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.orders.findOne(id);
  }

  /** Called by the storefront after the buyer funds the escrow on-chain. */
  @Post(':id/link-chain')
  link(@Param('id') id: string, @Body() dto: LinkChainOrderDto) {
    return this.orders.linkChainOrder(id, dto);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string) {
    return this.orders.cancel(id);
  }
}
