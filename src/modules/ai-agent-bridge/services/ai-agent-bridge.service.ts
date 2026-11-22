import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';

import { createHash, randomBytes } from 'crypto';
import {
  AiAgentConnectionStatusEnum,
  AiAgentTransportTypeEnum,
  AiSandboxToolNameEnum,
} from 'src/common/enum/ai-agent-bridge.enum';
import { AiHandlingModeEnum } from 'src/common/enum/permission.enum';
import { RealtimeEmitterService } from 'src/common/websocket/realtime-emitter.service';
import {
  RequestAiCopilotDraftDto,
  SubmitLocalAgentDraftCallbackDto,
  UpsertAiAgentConnectionDto,
  UpsertAiKnowledgeDocDto,
} from 'src/dto/ai-agent-bridge/ai-agent-bridge.dto';
import { AiAgentConnectionEntity } from 'src/entity/ai-agent-connection.entity';
import { AiKnowledgeDocumentEntity } from 'src/entity/ai-knowledge-document.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { Repository } from 'typeorm';

@Injectable()
export class AiAgentBridgeService {
  private readonly logger = new Logger(AiAgentBridgeService.name);

  constructor(
    @InjectRepository(AiAgentConnectionEntity)
    private readonly connectionRepo: Repository<AiAgentConnectionEntity>,
    @InjectRepository(AiKnowledgeDocumentEntity)
    private readonly knowledgeRepo: Repository<AiKnowledgeDocumentEntity>,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    private readonly realtimeEmitter: RealtimeEmitterService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  public hashAgentKey(rawKey: string): string {
    return createHash('sha256').update(rawKey).digest('hex');
  }

  public async listConnections(shopId: string): Promise<AiAgentConnectionEntity[]> {
    return this.connectionRepo.find({
      where: { shopId },
      order: { isDefaultForShop: 'DESC', updatedAt: 'DESC' },
    });
  }

  public async upsertConnection(
    shopId: string,
    userId: string,
    dto: UpsertAiAgentConnectionDto,
  ): Promise<{ connection: AiAgentConnectionEntity; plainAgentKeyOnce?: string }> {
    let entity: AiAgentConnectionEntity | null = null;
    let plainAgentKeyOnce: string | undefined;

    if (dto.connectionId) {
      entity = await this.connectionRepo.findOne({
        where: { id: dto.connectionId, shopId },
      });
      if (!entity) {
        throw new NotFoundException('AI agent connection not found');
      }
      entity.updatedBy = userId;
    } else {
      plainAgentKeyOnce = `sk_local_${randomBytes(24).toString('hex')}`;
      entity = this.connectionRepo.create({
        shopId,
        createdBy: userId,
        agentKeyHash: this.hashAgentKey(plainAgentKeyOnce),
        agentKeyPrefix: plainAgentKeyOnce.slice(0, 14),
        status: AiAgentConnectionStatusEnum.OFFLINE,
        telemetryJson: {
          lastPingLatencyMs: null,
          activeSocketId: null,
          totalDraftsGenerated: 0,
          totalAutopilotRepliesSent: 0,
          totalToolCallsExecuted: 0,
          lastErrorMessage: null,
        },
      });
    }

    if (dto.isDefaultForShop) {
      await this.connectionRepo.update({ shopId }, { isDefaultForShop: false });
    }

    entity.name = dto.name.trim();
    entity.transportType = dto.transportType;
    entity.endpointUrl = dto.endpointUrl?.trim() || null;
    entity.modelName = dto.modelName.trim();
    entity.systemPrompt = dto.systemPrompt?.trim() || null;
    entity.allowedToolsJson = dto.allowedToolsJson;
    entity.confidenceThreshold = dto.confidenceThreshold;
    entity.isDefaultForShop = Boolean(dto.isDefaultForShop);

    const saved = await this.connectionRepo.save(entity);
    return { connection: saved, plainAgentKeyOnce };
  }

  public async rotateAgentKey(
    shopId: string,
    connectionId: string,
    userId: string,
  ): Promise<{ connectionId: string; agentKeyPrefix: string; plainAgentKeyOnce: string }> {
    const entity = await this.connectionRepo.findOne({
      where: { id: connectionId, shopId },
    });
    if (!entity) {
      throw new NotFoundException('AI agent connection not found');
    }

    const plainAgentKeyOnce = `sk_local_${randomBytes(24).toString('hex')}`;
    entity.agentKeyHash = this.hashAgentKey(plainAgentKeyOnce);
    entity.agentKeyPrefix = plainAgentKeyOnce.slice(0, 14);
    entity.updatedBy = userId;
    await this.connectionRepo.save(entity);

    return {
      connectionId: entity.id,
      agentKeyPrefix: entity.agentKeyPrefix,
      plainAgentKeyOnce,
    };
  }

  public async authenticateByAgentKey(rawKey: string): Promise<AiAgentConnectionEntity | null> {
    if (!rawKey) return null;
    return this.connectionRepo.findOne({
      where: { agentKeyHash: this.hashAgentKey(rawKey.trim()) },
    });
  }

  public async markAgentOnline(connectionId: string, socketId: string): Promise<void> {
    const entity = await this.connectionRepo.findOne({ where: { id: connectionId } });
    if (!entity) return;
    entity.status = AiAgentConnectionStatusEnum.ONLINE;
    entity.lastHeartbeatAt = new Date();
    entity.telemetryJson = {
      ...(entity.telemetryJson ?? {
        lastPingLatencyMs: null,
        activeSocketId: null,
        totalDraftsGenerated: 0,
        totalAutopilotRepliesSent: 0,
        totalToolCallsExecuted: 0,
        lastErrorMessage: null,
      }),
      activeSocketId: socketId,
      lastErrorMessage: null,
    };
    await this.connectionRepo.save(entity);
  }

  public async markAgentOffline(connectionId: string): Promise<void> {
    const entity = await this.connectionRepo.findOne({ where: { id: connectionId } });
    if (!entity) return;
    entity.status = AiAgentConnectionStatusEnum.OFFLINE;
    if (entity.telemetryJson) {
      entity.telemetryJson = { ...entity.telemetryJson, activeSocketId: null };
    }
    await this.connectionRepo.save(entity);
  }

  public async listKnowledgeDocs(shopId: string): Promise<AiKnowledgeDocumentEntity[]> {
    return this.knowledgeRepo.find({
      where: { shopId },
      order: { updatedAt: 'DESC' },
    });
  }

  public async upsertKnowledgeDoc(
    shopId: string,
    userId: string,
    dto: UpsertAiKnowledgeDocDto,
  ): Promise<AiKnowledgeDocumentEntity> {
    let doc: AiKnowledgeDocumentEntity | null = null;
    if (dto.documentId) {
      doc = await this.knowledgeRepo.findOne({ where: { id: dto.documentId, shopId } });
      if (!doc) {
        throw new NotFoundException('Knowledge document not found');
      }
      doc.updatedBy = userId;
    } else {
      doc = this.knowledgeRepo.create({ shopId, createdBy: userId });
    }

    doc.title = dto.title.trim();
    doc.category = dto.category.trim().toUpperCase();
    doc.contentMarkdown = dto.contentMarkdown.trim();
    doc.keywordsJson = dto.keywordsJson ?? [];
    doc.chunkCount = Math.max(1, Math.ceil(doc.contentMarkdown.length / 600));
    doc.isActive = dto.isActive ?? true;

    return this.knowledgeRepo.save(doc);
  }

  /**
   * Truy xuất top-K đoạn tri thức RAG phù hợp nhất từ kho tài liệu của shop theo trọng số từ khóa.
   */
  public async searchRelevantKnowledgeChunks(
    shopId: string,
    queryText: string,
    topK = 3,
  ): Promise<
    Array<{ documentId: string; title: string; category: string; snippet: string; score: number }>
  > {
    const docs = await this.knowledgeRepo.find({ where: { shopId, isActive: true } });
    const tokens = queryText
      .toLowerCase()
      .split(/[\s,.;:!?()]+/)
      .filter((t) => t.length >= 2);

    const scored = docs
      .map((doc) => {
        const hay =
          `${doc.title} ${(doc.keywordsJson ?? []).join(' ')} ${doc.contentMarkdown}`.toLowerCase();
        let score = 0;
        for (const token of tokens) {
          if (hay.includes(token)) score += 1;
        }
        return {
          documentId: doc.id,
          title: doc.title,
          category: doc.category,
          snippet: doc.contentMarkdown.slice(0, 600),
          score,
        };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    return scored;
  }

  public async updateConversationAiMode(
    shopId: string,
    conversationId: string,
    aiHandlingMode: AiHandlingModeEnum,
  ): Promise<ConversationEntity> {
    const conv = await this.conversationRepo.findOne({
      where: { id: conversationId, shopId },
    });
    if (!conv) {
      throw new NotFoundException('Conversation not found');
    }
    conv.aiHandlingMode = aiHandlingMode;
    return this.conversationRepo.save(conv);
  }

  /**
   * Điều phối yêu cầu sinh câu trả lời gợi ý (COPILOT) hoặc tự động trả lời (AUTOPILOT)
   * sang máy chủ Local AI Agent đang kết nối qua /agent-bridge hoặc LOCAL_HTTP.
   */
  public async dispatchCopilotDraftRequest(
    shopId: string,
    dto: RequestAiCopilotDraftDto,
  ): Promise<{
    dispatched: boolean;
    mode: AiHandlingModeEnum;
    connectionId?: string;
    ragChunksCount: number;
  }> {
    const conv = await this.conversationRepo.findOne({
      where: { id: dto.conversationId, shopId },
    });
    if (!conv) {
      throw new NotFoundException('Conversation not found');
    }

    if (conv.aiHandlingMode === AiHandlingModeEnum.HUMAN_ONLY) {
      return { dispatched: false, mode: conv.aiHandlingMode, ragChunksCount: 0 };
    }

    const connection = await this.connectionRepo.findOne({
      where: { shopId, isDefaultForShop: true },
    });
    if (!connection) {
      return { dispatched: false, mode: conv.aiHandlingMode, ragChunksCount: 0 };
    }

    const ragChunks = await this.searchRelevantKnowledgeChunks(shopId, dto.customerMessageText, 3);
    const requestPayload = {
      shopId,
      connectionId: connection.id,
      conversationId: conv.id,
      customerId: dto.customerId ?? conv.customerId,
      aiHandlingMode: conv.aiHandlingMode,
      modelName: connection.modelName,
      systemPrompt: connection.systemPrompt,
      allowedTools: connection.allowedToolsJson,
      confidenceThreshold: Number(connection.confidenceThreshold),
      customerMessageText: dto.customerMessageText,
      ragContext: ragChunks,
    };

    if (connection.transportType === AiAgentTransportTypeEnum.REVERSE_WS) {
      this.realtimeEmitter.emitToRoom(
        'agent-bridge',
        `agent:${connection.id}`,
        'agent:draft_request',
        requestPayload,
      );
      return {
        dispatched: true,
        mode: conv.aiHandlingMode,
        connectionId: connection.id,
        ragChunksCount: ragChunks.length,
      };
    }

    if (
      connection.transportType === AiAgentTransportTypeEnum.LOCAL_HTTP &&
      connection.endpointUrl
    ) {
      try {
        const response = await fetch(connection.endpointUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload),
          signal: AbortSignal.timeout(12000),
        });
        if (response.ok) {
          const data = (await response.json()) as {
            draftText?: string;
            confidence?: number;
            usedTools?: string[];
          };
          if (data.draftText) {
            await this.handleLocalAgentDraftCallback(shopId, connection.id, {
              conversationId: conv.id,
              draftText: data.draftText,
              confidence: Number(data.confidence ?? 0.8),
              usedTools: data.usedTools ?? [],
              citedKnowledgeTitles: ragChunks.map((c) => c.title),
            });
          }
        }
      } catch (err) {
        this.logger.warn(`Local HTTP agent call failed: ${String(err)}`);
      }
    }

    return {
      dispatched: true,
      mode: conv.aiHandlingMode,
      connectionId: connection.id,
      ragChunksCount: ragChunks.length,
    };
  }

  /**
   * Nhận kết quả trả về từ Local AI Agent:
   * - Nếu AUTOPILOT và confidence >= threshold: phát sự kiện tự gửi tin nhắn ra kênh.
   * - Nếu AUTOPILOT nhưng confidence < threshold: tự hạ cấp về HUMAN_ONLY và báo nhân viên.
   * - Nếu COPILOT: bắn socket `inbox:ai_copilot_draft_ready` để hiện AICopilotDraftBar.
   */
  public async handleLocalAgentDraftCallback(
    shopId: string,
    connectionId: string,
    dto: SubmitLocalAgentDraftCallbackDto,
  ): Promise<{ actionTaken: 'AUTOPILOT_SENT' | 'COPILOT_READY' | 'ESCALATED_TO_HUMAN' }> {
    const [conv, connection] = await Promise.all([
      this.conversationRepo.findOne({ where: { id: dto.conversationId, shopId } }),
      this.connectionRepo.findOne({ where: { id: connectionId, shopId } }),
    ]);

    if (!conv || !connection) {
      throw new NotFoundException('Conversation or AI agent connection not found');
    }

    const threshold = Number(connection.confidenceThreshold ?? 0.88);
    const telemetry = connection.telemetryJson ?? {
      lastPingLatencyMs: null,
      activeSocketId: null,
      totalDraftsGenerated: 0,
      totalAutopilotRepliesSent: 0,
      totalToolCallsExecuted: 0,
      lastErrorMessage: null,
    };

    if (conv.aiHandlingMode === AiHandlingModeEnum.AUTOPILOT) {
      if (dto.confidence >= threshold) {
        this.eventEmitter.emit('ai.autopilot.send_reply', {
          shopId,
          conversationId: conv.id,
          content: dto.draftText,
          confidence: dto.confidence,
          modelName: connection.modelName,
        });
        connection.telemetryJson = {
          ...telemetry,
          totalDraftsGenerated: telemetry.totalDraftsGenerated + 1,
          totalAutopilotRepliesSent: telemetry.totalAutopilotRepliesSent + 1,
        };
        await this.connectionRepo.save(connection);
        return { actionTaken: 'AUTOPILOT_SENT' };
      }

      // Độ tự tin thấp hơn ngưỡng an toàn => hạ cấp về HUMAN_ONLY để nhân viên trực ca tiếp quản
      conv.aiHandlingMode = AiHandlingModeEnum.HUMAN_ONLY;
      await this.conversationRepo.save(conv);
      this.realtimeEmitter.emitToRoom('chat', `shop:${shopId}`, 'inbox:ai_copilot_draft_ready', {
        conversationId: conv.id,
        draftText: dto.draftText,
        confidence: dto.confidence,
        threshold,
        escalatedToHuman: true,
        usedTools: dto.usedTools ?? [],
        citedKnowledgeTitles: dto.citedKnowledgeTitles ?? [],
        generatedAt: new Date().toISOString(),
      });
      return { actionTaken: 'ESCALATED_TO_HUMAN' };
    }

    connection.telemetryJson = {
      ...telemetry,
      totalDraftsGenerated: telemetry.totalDraftsGenerated + 1,
    };
    await this.connectionRepo.save(connection);

    this.realtimeEmitter.emitToRoom('chat', `shop:${shopId}`, 'inbox:ai_copilot_draft_ready', {
      conversationId: conv.id,
      draftText: dto.draftText,
      confidence: dto.confidence,
      threshold,
      escalatedToHuman: false,
      usedTools: dto.usedTools ?? [],
      citedKnowledgeTitles: dto.citedKnowledgeTitles ?? [],
      generatedAt: new Date().toISOString(),
    });

    return { actionTaken: 'COPILOT_READY' };
  }
}
