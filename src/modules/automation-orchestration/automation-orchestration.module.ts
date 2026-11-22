import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { WebSocketModule } from 'src/common/websocket/socket-state.module';
import { AiAgentConnectionEntity } from 'src/entity/ai-agent-connection.entity';
import { AutomationExecutionTraceEntity } from 'src/entity/automation-execution-trace.entity';
import { AutomationRuleEntity } from 'src/entity/automation-rule.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { CustomTagEntity } from 'src/entity/custom-tag.entity';
import { CustomerProfileEntity } from 'src/entity/customer-profile.entity';
import { MessageEntity } from 'src/entity/message.entity';
import { PosOrderEntity } from 'src/entity/pos-order.entity';
import { SavedFilterViewEntity } from 'src/entity/saved-filter-view.entity';
import { ShopWorkspaceEntity } from 'src/entity/shop-workspace.entity';
import { AiAgentBridgeModule } from 'src/modules/ai-agent-bridge/ai-agent-bridge.module';
import { BotAutomationModule } from 'src/modules/bot-automation/bot-automation.module';
import { CatalogPosModule } from 'src/modules/catalog-pos/catalog-pos.module';
import { ChannelsModule } from 'src/modules/channels/channels.module';
import { ChatModule } from 'src/modules/chat/chat.module';
import { IamModule } from 'src/modules/iam/iam.module';
import { TagsModule } from 'src/modules/tags/tags.module';

import { AutomationOrchestrationController } from './automation-orchestration.controller';
import { AutomationExecutionBridgeListener } from './listeners/automation-execution-bridge.listener';
import { AutomationArbitrationService } from './services/automation-arbitration.service';
import { AutomationRuleEngineService } from './services/automation-rule-engine.service';
import { ContentSignalExtractorService } from './services/content-signal-extractor.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AutomationRuleEntity,
      AutomationExecutionTraceEntity,
      SavedFilterViewEntity,
      ConversationEntity,
      MessageEntity,
      ShopWorkspaceEntity,
      PosOrderEntity,
      CustomerProfileEntity,
      CustomTagEntity,
      AiAgentConnectionEntity,
    ]),
    WebSocketModule,
    IamModule,
    ChatModule,
    ChannelsModule,
    CatalogPosModule,
    BotAutomationModule,
    AiAgentBridgeModule,
    TagsModule,
  ],
  controllers: [AutomationOrchestrationController],
  providers: [
    AutomationExecutionBridgeListener,
    AutomationArbitrationService,
    ContentSignalExtractorService,
    AutomationRuleEngineService,
  ],
  exports: [
    AutomationExecutionBridgeListener,
    AutomationArbitrationService,
    ContentSignalExtractorService,
    AutomationRuleEngineService,
  ],
})
export class AutomationOrchestrationModule {}
