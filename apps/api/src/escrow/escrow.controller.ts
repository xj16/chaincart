import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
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

  /** Read a single on-chain order by id. */
  @Get('orders/:id')
  order(@Param('id', ParseIntPipe) id: number) {
    return this.escrow.getOrder(id);
  }
}
