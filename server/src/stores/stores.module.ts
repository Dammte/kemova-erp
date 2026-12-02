import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { CommissionSettlement } from './entities/commission-settlement.entity';
import { StoreCommissionChange } from './entities/store-commission-change.entity';
import { StoreGrant } from './entities/store-grant.entity';
import { Store } from './entities/store.entity';
import { StoresController } from './stores.controller';
import { StoreGrantsService } from './store-grants.service';
import { StoresService } from './stores.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Store,
      StoreCommissionChange,
      CommissionSettlement,
      StoreGrant,
      User,
    ]),
  ],
  controllers: [StoresController],
  providers: [StoresService, StoreGrantsService],
  exports: [StoresService],
})
export class StoresModule {}
