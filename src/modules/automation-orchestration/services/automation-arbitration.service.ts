import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';

import { InjectRedis } from '@nestjs-modules/ioredis';
import Redis from 'ioredis';
import { AutomationDecisionStatusEnum, DomainEventTopicEnum } from 'src/common/enum';
import { RealtimeEmitterService } from 'src/common/websocket/realtime-emitter.service';
import { SOCKET_CONFIG } from 'src/config/websocket/socket.config';
import { UpdateAutomationGovernanceConfigDto } from 'src/dto/automation-orchestration/automation-orchestration.dto';
import {
  ShopAutomationGovernanceConfig,
  ShopWorkspaceEntity,
} from 'src/entity/shop-workspace.entity';
import { Repository } from 'typeorm';

export interface ArbitrationGateResult {
  allowed: boolean;
  decisionStatus: AutomationDecisionStatusEnum;
  reason?: string;
}

const DEFAULT_GOVERNANCE_CONFIG: ShopAutomationGovernanceConfig = {
  humanOverrideCooldownMinutes: 30,
  maxAutomationRecursionDepth: 3,
  pauseBotTagIds: [],
  pauseAiTagIds: [],
  orderStatusToTagMappingJson: {},
};

const SENSITIVE_KEY_PATTERN =
  /(phone|mobile|tel|costprice|unitcost|cogs|password|secret|token|apikey|authorization)/i;
const VN_PHONE_PATTERN = /(?:\+84|84|0)(?:3|5|7|8|9)[0-9]{8}\b/g;

@Injectable()
export class AutomationArbitrationService {
  private readonly logger = new Logger(AutomationArbitrationService.name);

  constructor(
    @InjectRepository(ShopWorkspaceEntity)
    private readonly shopRepo: Repository<ShopWorkspaceEntity>,
    @InjectRedis()
    private readonly redis: Redis,
    private readonly realtimeEmitter: RealtimeEmitterService,
  ) {}

  private buildHumanOverrideRedisKey(shopId: string, conversationId: string): string {
    return `automation:human_override:${shopId}:${conversationId}`;
  }

  public async getGovernanceConfig(shopId: string): Promise<ShopAutomationGovernanceConfig> {
    const shop = await this.shopRepo.findOne({
      where: { id: shopId },
      select: ['id', 'automationGovernanceConfigJson'],
    });
    if (!shop) {
      throw new NotFoundException('SHOP_WORKSPACE_NOT_FOUND');
    }

    const stored = shop.automationGovernanceConfigJson;
    return {
      humanOverrideCooldownMinutes:
        typeof stored?.humanOverrideCooldownMinutes === 'number'
          ? stored.humanOverrideCooldownMinutes
          : DEFAULT_GOVERNANCE_CONFIG.humanOverrideCooldownMinutes,
      maxAutomationRecursionDepth:
        typeof stored?.maxAutomationRecursionDepth === 'number'
          ? stored.maxAutomationRecursionDepth
          : DEFAULT_GOVERNANCE_CONFIG.maxAutomationRecursionDepth,
      pauseBotTagIds: Array.isArray(stored?.pauseBotTagIds) ? stored.pauseBotTagIds : [],
      pauseAiTagIds: Array.isArray(stored?.pauseAiTagIds) ? stored.pauseAiTagIds : [],
      orderStatusToTagMappingJson:
        stored?.orderStatusToTagMappingJson &&
        typeof stored.orderStatusToTagMappingJson === 'object'
          ? stored.orderStatusToTagMappingJson
          : {},
      updatedAt: stored?.updatedAt,
    };
  }

  public async updateGovernanceConfig(
    shopId: string,
    dto: UpdateAutomationGovernanceConfigDto,
  ): Promise<ShopAutomationGovernanceConfig> {
    const current = await this.getGovernanceConfig(shopId);
    const nextConfig: ShopAutomationGovernanceConfig = {
      humanOverrideCooldownMinutes:
        dto.humanOverrideCooldownMinutes ?? current.humanOverrideCooldownMinutes,
      maxAutomationRecursionDepth:
        dto.maxAutomationRecursionDepth ?? current.maxAutomationRecursionDepth,
      pauseBotTagIds: dto.pauseBotTagIds ?? current.pauseBotTagIds,
      pauseAiTagIds: dto.pauseAiTagIds ?? current.pauseAiTagIds,
      orderStatusToTagMappingJson:
        dto.orderStatusToTagMappingJson ?? current.orderStatusToTagMappingJson,
      updatedAt: new Date().toISOString(),
    };

    await this.shopRepo.update({ id: shopId }, { automationGovernanceConfigJson: nextConfig });

    return nextConfig;
  }

  /**
   * Tự động bật cửa sổ Human-Override Cooldown ngay khi nhân viên Sale gửi tin nhắn thủ công
   * để ngăn Botcake hoặc AI Autopilot trả lời đè lên câu tư vấn của con người.
   */
  @OnEvent(DomainEventTopicEnum.CHAT_MESSAGE_OUTBOUND_BY_HUMAN, { async: true })
  public async handleHumanOutboundMessage(payload: {
    shopId: string;
    conversationId: string;
    senderId: string;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId) return;

    try {
      const config = await this.getGovernanceConfig(payload.shopId);
      const cooldownSeconds = Math.max(0, config.humanOverrideCooldownMinutes) * 60;
      if (cooldownSeconds <= 0) return;

      const activatedAt = new Date().toISOString();
      const redisKey = this.buildHumanOverrideRedisKey(payload.shopId, payload.conversationId);

      await this.redis.set(
        redisKey,
        JSON.stringify({
          actorUserId: payload.senderId,
          activatedAt,
          cooldownSeconds,
        }),
        'EX',
        cooldownSeconds,
      );

      this.realtimeEmitter.emitToConversation(
        SOCKET_CONFIG.namespaces.CHAT,
        payload.conversationId,
        SOCKET_CONFIG.events.AUTOMATION.HUMAN_OVERRIDE_ACTIVE,
        {
          shopId: payload.shopId,
          conversationId: payload.conversationId,
          active: true,
          actorUserId: payload.senderId,
          remainingSeconds: cooldownSeconds,
          activatedAt,
        },
      );
    } catch (err) {
      this.logger.warn(
        `Failed setting Human-Override cooldown on conv ${payload.conversationId}: ${String(err)}`,
      );
    }
  }

  public async getHumanOverrideState(
    shopId: string,
    conversationId: string,
  ): Promise<{
    active: boolean;
    remainingSeconds: number;
    actorUserId: string | null;
    activatedAt: string | null;
  }> {
    const redisKey = this.buildHumanOverrideRedisKey(shopId, conversationId);
    const [rawVal, ttl] = await Promise.all([
      this.redis.get(redisKey).catch(() => null),
      this.redis.ttl(redisKey).catch(() => -2),
    ]);

    if (!rawVal || ttl <= 0) {
      return { active: false, remainingSeconds: 0, actorUserId: null, activatedAt: null };
    }

    try {
      const parsed = JSON.parse(rawVal) as { actorUserId?: string; activatedAt?: string };
      return {
        active: true,
        remainingSeconds: ttl,
        actorUserId: parsed.actorUserId || null,
        activatedAt: parsed.activatedAt || null,
      };
    } catch {
      return { active: true, remainingSeconds: ttl, actorUserId: null, activatedAt: null };
    }
  }

  public async releaseHumanOverride(
    shopId: string,
    conversationId: string,
    actorUserId: string,
  ): Promise<{ conversationId: string; released: boolean }> {
    const redisKey = this.buildHumanOverrideRedisKey(shopId, conversationId);
    await this.redis.del(redisKey).catch(() => 0);

    this.realtimeEmitter.emitToConversation(
      SOCKET_CONFIG.namespaces.CHAT,
      conversationId,
      SOCKET_CONFIG.events.AUTOMATION.HUMAN_OVERRIDE_ACTIVE,
      {
        shopId,
        conversationId,
        active: false,
        releasedByUserId: actorUserId,
        remainingSeconds: 0,
      },
    );

    return { conversationId, released: true };
  }

  /**
   * Kiểm định 3 tầng phân xử: (1) Anti-Loop & Depth, (2) Human-Override Cooldown, (3) Tag-Gate.
   */
  public async evaluateArbitrationGate(params: {
    shopId: string;
    conversationId?: string | null;
    ruleId?: string;
    activeTagIds?: string[] | null;
    targetEngine: 'RULE' | 'BOT' | 'AI';
    bypassHumanOverride?: boolean;
    recursionDepth?: number;
    visitedRuleIds?: string[];
  }): Promise<ArbitrationGateResult> {
    const config = await this.getGovernanceConfig(params.shopId);
    const depth = params.recursionDepth ?? 0;

    if (depth >= config.maxAutomationRecursionDepth) {
      return {
        allowed: false,
        decisionStatus: AutomationDecisionStatusEnum.ABORTED_LOOP_DETECTED,
        reason: `Vượt ngưỡng đệ quy tối đa (${config.maxAutomationRecursionDepth})`,
      };
    }

    if (params.ruleId && params.visitedRuleIds?.includes(params.ruleId)) {
      return {
        allowed: false,
        decisionStatus: AutomationDecisionStatusEnum.ABORTED_LOOP_DETECTED,
        reason: `Phát hiện vòng lặp trên luật ${params.ruleId}`,
      };
    }

    if (!params.bypassHumanOverride && params.conversationId) {
      const overrideState = await this.getHumanOverrideState(params.shopId, params.conversationId);
      if (overrideState.active) {
        return {
          allowed: false,
          decisionStatus: AutomationDecisionStatusEnum.BLOCKED_HUMAN_OVERRIDE,
          reason: `Nhân viên đang tiếp quản hội thoại (còn ${overrideState.remainingSeconds}s)`,
        };
      }
    }

    const activeTags = new Set(params.activeTagIds || []);
    if (params.targetEngine === 'BOT' && config.pauseBotTagIds.length > 0) {
      const hitTag = config.pauseBotTagIds.find((id) => activeTags.has(id));
      if (hitTag) {
        return {
          allowed: false,
          decisionStatus: AutomationDecisionStatusEnum.BLOCKED_TAG_GATE,
          reason: `Hội thoại đang gắn Tag chặn Bot (${hitTag})`,
        };
      }
    }

    if (params.targetEngine === 'AI' && config.pauseAiTagIds.length > 0) {
      const hitTag = config.pauseAiTagIds.find((id) => activeTags.has(id));
      if (hitTag) {
        return {
          allowed: false,
          decisionStatus: AutomationDecisionStatusEnum.BLOCKED_TAG_GATE,
          reason: `Hội thoại đang gắn Tag chặn AI Agent (${hitTag})`,
        };
      }
    }

    return {
      allowed: true,
      decisionStatus: AutomationDecisionStatusEnum.EXECUTED,
    };
  }

  /**
   * Làm sạch dữ liệu nhạy cảm (SĐT plaintext, costPrice, token) trước khi lưu vào Trace Snapshot
   * để đảm bảo tuân thủ Field-Level Security (FLS) và PII Vault.
   */
  public sanitizeSnapshotForTrace(
    input: Record<string, unknown> | null | undefined,
    depth = 0,
  ): Record<string, unknown> | null {
    if (!input || typeof input !== 'object' || depth > 4) {
      return null;
    }

    const cleaned: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        cleaned[key] = '[REDACTED]';
        continue;
      }

      if (typeof value === 'string') {
        cleaned[key] = value.replace(VN_PHONE_PATTERN, '[REDACTED_PHONE]').slice(0, 500);
      } else if (Array.isArray(value)) {
        cleaned[key] = value.slice(0, 20).map((item) => {
          if (typeof item === 'string') {
            return item.replace(VN_PHONE_PATTERN, '[REDACTED_PHONE]').slice(0, 200);
          }
          if (item && typeof item === 'object') {
            return this.sanitizeSnapshotForTrace(item as Record<string, unknown>, depth + 1);
          }
          return item;
        });
      } else if (value && typeof value === 'object') {
        cleaned[key] = this.sanitizeSnapshotForTrace(value as Record<string, unknown>, depth + 1);
      } else {
        cleaned[key] = value;
      }
    }
    return cleaned;
  }
}
