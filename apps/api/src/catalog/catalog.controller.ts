import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { PRODUCTS, findProduct } from './products.data';

@Controller('products')
export class CatalogController {
  @Get()
  list() {
    return PRODUCTS;
  }

  @Get(':id')
  get(@Param('id') id: string) {
    const product = findProduct(id);
    if (!product) {
      throw new NotFoundException(`Unknown product "${id}"`);
    }
    return product;
  }
}
