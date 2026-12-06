import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { LocateRepairDto, TrackRepairDto } from './track-repair.dto';
import { TrackingService } from './tracking.service';

@Controller('tracking')
export class TrackingController {
  constructor(private readonly tracking: TrackingService) {}

  /**
   * «Localiza mi reparación», without signing in. POST keeps the phone
   * digits out of URLs and logs; few tries per IP stop guessing.
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 15 * 60_000 } })
  @Post()
  @HttpCode(200)
  find(@Body() dto: TrackRepairDto) {
    return this.tracking.find(dto.code, dto.phone);
  }

  /**
   * «Localizar reparación» inside the app: the code alone, for any signed-in
   * account, limited to the stores it may see.
   */
  @Get('locate')
  locate(@Query() dto: LocateRepairDto, @CurrentUser() user: AuthUser) {
    return this.tracking.locate(dto.code, user);
  }
}
