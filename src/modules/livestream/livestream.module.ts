import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { QUEUE_NAME } from 'src/constants/queue.constant';
import { LivestreamSessionCartEntity } from 'src/entity/livestream-session-cart.entity';
import { LivestreamSessionEntity } from 'src/entity/livestream-session.entity';
import { PosOrderEntity } from 'src/entity/pos-order.entity';
import { CatalogPosModule } from 'src/modules/catalog-pos/catalog-pos.module';
import { CrmModule } from 'src/modules/crm/crm.module';
import { IamModule } from 'src/modules/iam/iam.module';

import { LivestreamController } from './livestream.controller';
import { LivestreamConsoleService } from './services/livestream-console.service';

@Module({
  imports: [
    IamModule,
    CrmModule,
    CatalogPosModule,
    BullModule.registerQueue({ name: QUEUE_NAME.WEBHOOK_INBOUND_HIGH_PRIORITY }),
    TypeOrmModule.forFeature([
      LivestreamSessionEntity,
      LivestreamSessionCartEntity,
      PosOrderEntity,
    ]),
  ],
  controllers: [LivestreamController],
  providers: [LivestreamConsoleService],
  exports: [LivestreamConsoleService],
})
export class LivestreamModule {}
