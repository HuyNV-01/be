import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { QUEUE_NAME } from 'src/constants/queue.constant';
import { BotBroadcastCampaignEntity } from 'src/entity/bot-broadcast-campaign.entity';
import { BotFlowExecutionLogEntity } from 'src/entity/bot-flow-execution-log.entity';
import { BotFlowGraphEntity } from 'src/entity/bot-flow-graph.entity';
import { BotSequenceSubscriptionEntity } from 'src/entity/bot-sequence-subscription.entity';
import { ChannelIntegrationEntity } from 'src/entity/channel-integration.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { CustomerProfileEntity } from 'src/entity/customer-profile.entity';
import { CrmModule } from 'src/modules/crm/crm.module';
import { IamModule } from 'src/modules/iam/iam.module';

import { BotAutomationController } from './bot-automation.controller';
import {
  BotBroadcastDispatchProcessor,
  BotFlowExecutionProcessor,
  BotSequence24hProcessor,
} from './bot-automation.processor';
import { BotDagExecutorService } from './services/bot-dag-executor.service';
import { BotSequence24hService } from './services/bot-sequence-24h.service';
import { SafeBroadcastCampaignService } from './services/safe-broadcast-campaign.service';
import { ZaloZnsFallbackService } from './services/zalo-zns-fallback.service';

@Module({
  imports: [
    IamModule,
    CrmModule,
    BullModule.registerQueue(
      { name: QUEUE_NAME.BOT_FLOW_EXECUTION },
      { name: QUEUE_NAME.BOT_SEQUENCE_24H },
      { name: QUEUE_NAME.BOT_BROADCAST_DISPATCH },
    ),
    TypeOrmModule.forFeature([
      BotFlowGraphEntity,
      BotSequenceSubscriptionEntity,
      BotFlowExecutionLogEntity,
      BotBroadcastCampaignEntity,
      ConversationEntity,
      CustomerProfileEntity,
      ChannelIntegrationEntity,
    ]),
  ],
  controllers: [BotAutomationController],
  providers: [
    BotDagExecutorService,
    BotSequence24hService,
    ZaloZnsFallbackService,
    SafeBroadcastCampaignService,
    BotFlowExecutionProcessor,
    BotSequence24hProcessor,
    BotBroadcastDispatchProcessor,
  ],
  exports: [BotDagExecutorService, BotSequence24hService, ZaloZnsFallbackService],
})
export class BotAutomationModule {}
