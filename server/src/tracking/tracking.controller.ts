import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator';
import { TrackRepairDto } from './track-repair.dto';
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
}
