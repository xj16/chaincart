import {
  IsArray,
  IsEthereumAddress,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CartItemDto {
  @IsString()
  productId!: string;

  @IsInt()
  @IsPositive()
  quantity!: number;
}

export class CreateOrderDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CartItemDto)
  items!: CartItemDto[];

  @IsOptional()
  @IsEthereumAddress()
  buyer?: string;
}

export class LinkChainOrderDto {
  @IsInt()
  @Min(1)
  chainOrderId!: number;

  @IsString()
  txHash!: string;
}
