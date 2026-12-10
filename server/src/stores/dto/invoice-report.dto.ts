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

/** The reason is optional (Daniel, 2026-12-10). */
export class ExcludeOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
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
