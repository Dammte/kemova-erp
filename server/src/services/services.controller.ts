import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  ParseUUIDPipe,
  Query,
  Put,
  Header,
  HttpCode,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ServicesService } from './services.service';
import { viewFor } from './service-view';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { PricingSettingsDto } from './dto/pricing-settings.dto';
import { RatesAvailabilityDto } from './dto/rates-availability.dto';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { Service } from './entities/service.entity';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { UserRole } from '../users/entities/user.entity';

const MAX_CSV_BYTES = 5 * 1024 * 1024;

@ApiTags('services')
@Controller('services')
export class ServicesController {
  constructor(private readonly servicesService: ServicesService) {}

  @Post()
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Crear un nuevo servicio' })
  @ApiResponse({
    status: 201,
    description: 'Servicio creado exitosamente',
    type: Service,
  })
  @ApiResponse({ status: 400, description: 'Datos inválidos' })
  create(@Body() createServiceDto: CreateServiceDto) {
    return this.servicesService.create(createServiceDto);
  }

  @Get()
  @ApiOperation({ summary: 'Obtener todos los servicios' })
  @ApiResponse({
    status: 200,
    description: 'Lista de servicios',
    type: [Service],
  })
  @ApiQuery({
    name: 'category',
    required: false,
    description: 'Filtrar por categoría',
  })
  @ApiQuery({
    name: 'available',
    required: false,
    description: 'Filtrar por disponibilidad (true/false)',
  })
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('category') category?: string,
    @Query('available') available?: string,
  ) {
    // The cost columns only go to the owner (fase 1.5).
    const owner = user.role === UserRole.SUPER_ADMIN;
    if (category) {
      return this.servicesService
        .findByCategory(category, owner)
        .then((rows) => viewFor(rows, owner));
    }

    if (available === 'true') {
      return this.servicesService
        .findAvailable(owner)
        .then((rows) => viewFor(rows, owner));
    }

    return this.servicesService
      .findAll(owner)
      .then((rows) => viewFor(rows, owner));
  }

  /**
   * Design 2.3: the price list search behind «¿cuánto cuesta…?». Every word
   * must match the service, its category, model or brand, ignoring accents.
   * Stock is only for SUPER_ADMIN: partner stores never see it (decision 5).
   */
  @Get('rates')
  @ApiOperation({ summary: 'Buscar tarifas por servicio, modelo o marca' })
  @ApiQuery({ name: 'q', required: true, description: 'Texto a buscar' })
  async rates(
    @Query('q') q: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    const owner = user.role === UserRole.SUPER_ADMIN;
    return this.servicesService.searchRates(
      q ?? '',
      owner,
      !owner && (await this.servicesService.storeIsB2b(user.storeId)),
    );
  }

  /** Design R3: every available rate, for the model × repair matrix. */
  @Get('rates/all')
  @ApiOperation({ summary: 'Todas las tarifas disponibles (matriz)' })
  async allRates(@CurrentUser() user: AuthUser) {
    const owner = user.role === UserRole.SUPER_ADMIN;
    return this.servicesService.allRates(
      owner,
      !owner && (await this.servicesService.storeIsB2b(user.storeId)),
    );
  }

  /** Design 3.5: the catalog with withdrawn services; the part only for partners. */
  @Get('catalog')
  @ApiOperation({ summary: 'Catálogo de servicios con modelo y pieza' })
  catalog(@CurrentUser() user: AuthUser) {
    return this.servicesService.catalog(user.role === UserRole.SUPER_ADMIN);
  }

  /** «Coste y margen»: the rule behind the suggested prices, owner only. */
  @Get('pricing')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Regla del precio sugerido de las tarifas' })
  pricing() {
    return this.servicesService.pricing();
  }

  @Put('pricing')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Cambiar la regla del precio sugerido' })
  setPricing(@Body() dto: PricingSettingsDto) {
    return this.servicesService.setPricing(dto);
  }

  @Get('name/:name')
  @ApiOperation({ summary: 'Obtener un servicio por nombre' })
  @ApiResponse({
    status: 200,
    description: 'Servicio encontrado',
    type: Service,
  })
  @ApiResponse({ status: 404, description: 'Servicio no encontrado' })
  @ApiParam({ name: 'name', description: 'Nombre del servicio' })
  findByName(@Param('name') name: string, @CurrentUser() user: AuthUser) {
    const owner = user.role === UserRole.SUPER_ADMIN;
    return this.servicesService
      .findByName(name, owner)
      .then((rows) => viewFor(rows, owner));
  }

  /** How many of the usual repairs have no general service yet. */
  /** How many estimated rates «Añadir tarifas orientativas» would create. */
  @Get('estimates')
  @Roles(UserRole.SUPER_ADMIN)
  estimatesStatus() {
    return this.servicesService.estimatesStatus();
  }

  @Post('estimates')
  @Roles(UserRole.SUPER_ADMIN)
  addEstimates() {
    return this.servicesService.addEstimates();
  }

  @Get('defaults')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Servicios básicos que faltan' })
  defaultsStatus() {
    return this.servicesService.defaultsStatus();
  }

  /** Creates them without a price and not available; the owner prices them. */
  @Post('defaults')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Añadir los servicios básicos que faltan' })
  addDefaults() {
    return this.servicesService.addDefaults();
  }

  /** «Exportar tarifas»: a copy of the price list, also before an import. */
  @Get('export')
  @Roles(UserRole.SUPER_ADMIN)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="tarifas-kemova.csv"')
  exportRates() {
    return this.servicesService.exportRates();
  }

  /** «Importar tarifas»: without ?apply=true it only says what would change. */
  @Post('import')
  @Roles(UserRole.SUPER_ADMIN)
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_CSV_BYTES, files: 1, fields: 2 },
    }),
  )
  importRates(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query('apply') apply?: string,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Elige el archivo CSV de tarifas');
    }
    const text = file.buffer.toString('utf8');
    if (text.includes('\u0000')) {
      throw new BadRequestException('El archivo debe ser un CSV de texto');
    }
    return this.servicesService.importRates(text, apply === 'true');
  }

  /** Activa o desactiva de una vez las tarifas que se ven en la lista. */
  @Patch('availability')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Activar o desactivar varias tarifas' })
  setAvailability(@Body() dto: RatesAvailabilityDto) {
    return this.servicesService.setAvailability(dto.ids, dto.available);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener un servicio por ID' })
  @ApiResponse({
    status: 200,
    description: 'Servicio encontrado',
    type: Service,
  })
  @ApiResponse({ status: 404, description: 'Servicio no encontrado' })
  @ApiParam({ name: 'id', description: 'ID del servicio' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    const owner = user.role === UserRole.SUPER_ADMIN;
    return this.servicesService
      .findOne(id, owner)
      .then((row) => viewFor(row, owner));
  }

  @Patch(':id')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Actualizar un servicio' })
  @ApiResponse({
    status: 200,
    description: 'Servicio actualizado',
    type: Service,
  })
  @ApiResponse({ status: 404, description: 'Servicio no encontrado' })
  @ApiResponse({ status: 400, description: 'Datos inválidos' })
  @ApiParam({ name: 'id', description: 'ID del servicio' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateServiceDto: UpdateServiceDto,
  ) {
    return this.servicesService.update(id, updateServiceDto);
  }

  @Delete(':id')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Eliminar un servicio' })
  @ApiResponse({ status: 200, description: 'Servicio eliminado exitosamente' })
  @ApiResponse({ status: 404, description: 'Servicio no encontrado' })
  @ApiParam({ name: 'id', description: 'ID del servicio' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.servicesService.remove(id);
  }
}
