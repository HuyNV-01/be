import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiAgentConnectionEntity } from 'src/entity/ai-agent-connection.entity';
import { AiKnowledgeDocumentEntity } from 'src/entity/ai-knowledge-document.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { CustomTagEntity } from 'src/entity/custom-tag.entity';
import { CustomerProfileEntity } from 'src/entity/customer-profile.entity';
import { PosOrderEntity } from 'src/entity/pos-order.entity';
import { ProductVariantEntity } from 'src/entity/product-variant.entity';
import { WarehouseStockItemEntity } from 'src/entity/warehouse-stock-item.entity';
import { IamModule } from 'src/modules/iam/iam.module';
import { TagsModule } from 'src/modules/tags/tags.module';

import { AiAgentBridgeController } from './ai-agent-bridge.controller';
import { AiAgentBridgeGateway } from './ai-agent-bridge.gateway';
import { AgentToolSandboxService } from './services/agent-tool-sandbox.service';
import { AiAgentBridgeService } from './services/ai-agent-bridge.service';

@Module({
  imports: [
    IamModule,
    TagsModule,
    TypeOrmModule.forFeature([
      AiAgentConnectionEntity,
      AiKnowledgeDocumentEntity,
      ProductVariantEntity,
      WarehouseStockItemEntity,
      CustomerProfileEntity,
      PosOrderEntity,
      ConversationEntity,
      CustomTagEntity,
    ]),
  ],
  controllers: [AiAgentBridgeController],
  providers: [AiAgentBridgeService, AgentToolSandboxService, AiAgentBridgeGateway],
  exports: [AiAgentBridgeService, AgentToolSandboxService],
})
export class AiAgentBridgeModule {}
