import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { EscrowService } from './escrow.service';

@Controller('escrow')
export class EscrowController {
  constructor(private readonly escrow: EscrowService) {}

  /** Devnet + contract connectivity for a health dashboard. */
  @Get('status')
  status() {
    return this.escrow.status();
  }

  /** Address + ABI the storefront needs to submit wallet transactions. */
  @Get('contract')
  contract() {
    return this.escrow.contractInfo();
  }

  /**
   * List every on-chain order (newest first). Optionally filter by buyer
   * address with `?buyer=0x...`. Powers the storefront Orders page.
   */
  @Get('orders')
  list(@Query('buyer') buyer?: string) {
    return this.escrow.listOrders({ buyer });
  }

  /** Read a single on-chain order by id, with fee/payout preview. */
  @Get('orders/:id')
  order(@Param('id', ParseIntPipe) id: number) {
    return this.escrow.getOrder(id);
  }
}
