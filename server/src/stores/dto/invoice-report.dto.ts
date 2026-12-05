import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class OpenInvoiceReportDto {
  @IsUUID()
  storeId: string;

  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'El mes debe tener la forma AAAA-MM',
  })
  month: string;
}

export class ExcludeOrderDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe por qué no se factura' })
  @MaxLength(200)
  reason: string;
}

export class MarkReadyDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class RegisterInvoiceDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe el número de factura de Odoo' })
  @MaxLength(120)
  odooRef: string;
}
