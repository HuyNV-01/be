import { Process, Processor } from '@nestjs/bull';
import { InjectRepository } from '@nestjs/typeorm';

import type { Job } from 'bull';
import { JOB_NAME, QUEUE_NAME } from 'src/constants/queue.constant';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { Repository } from 'typeorm';

import { BotDagExecutorService } from './services/bot-dag-executor.service';
import { BotSequence24hService } from './services/bot-sequence-24h.service';
import { SafeBroadcastCampaignService } from './services/safe-broadcast-campaign.service';

@Processor(QUEUE_NAME.BOT_FLOW_EXECUTION)
export class BotFlowExecutionProcessor {
  constructor(
    private readonly dagExecutor: BotDagExecutorService,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
  ) {}

  @Process(JOB_NAME.EXECUTE_BOT_FLOW_DELAYED_NODE)
  async handleDelayedNode(
    job: Job<{
      shopId: string;
      flowId: string;
      conversationId: string;
      nextNodeId: string;
      abortIfCustomerReplied: boolean;
      abortIfOrderCreated: boolean;
      scheduledAtIso: string;
    }>,
  ): Promise<void> {
    const conv = await this.conversationRepo.findOne({
      where: { id: job.data.conversationId, shopId: job.data.shopId },
    });
    if (!conv) return;

    if (job.data.abortIfOrderCreated && conv.hasOrderCreated) return;
    if (
      job.data.abortIfCustomerReplied &&
      conv.lastCustomerMessageAt &&
      new Date(conv.lastCustomerMessageAt).getTime() > new Date(job.data.scheduledAtIso).getTime()
    ) {
      return;
    }

    await this.dagExecutor.executeFlowFromNode({
      shopId: job.data.shopId,
      flowId: job.data.flowId,
      conversationId: job.data.conversationId,
      startNodeId: job.data.nextNodeId,
    });
  }
}

@Processor(QUEUE_NAME.BOT_SEQUENCE_24H)
export class BotSequence24hProcessor {
  constructor(private readonly sequenceService: BotSequence24hService) {}

  @Process(JOB_NAME.EXECUTE_BOT_SEQUENCE_STEP)
  async handleSequenceStep(
    job: Job<{ subscriptionId: string; shopId: string; stepIndex: number }>,
  ): Promise<void> {
    await this.sequenceService.executeScheduledStep(job.data.subscriptionId, job.data.stepIndex);
  }
}

@Processor(QUEUE_NAME.BOT_BROADCAST_DISPATCH)
export class BotBroadcastDispatchProcessor {
  constructor(private readonly broadcastService: SafeBroadcastCampaignService) {}

  @Process(JOB_NAME.DISPATCH_BROADCAST_BATCH)
  async handleBroadcastRecipient(
    job: Job<{ shopId: string; campaignId: string; conversationId: string }>,
  ): Promise<void> {
    await this.broadcastService.processSingleBroadcastRecipient(job.data);
  }
}
