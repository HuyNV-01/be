import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';

import { InjectRedis } from '@nestjs-modules/ioredis';
import * as crypto from 'crypto';
import Redis from 'ioredis';
import {
  AiHandlingModeEnum,
  AutomationDecisionStatusEnum,
  AutomationDomainGroupEnum,
  AutomationExecutionContext,
  AutomationTraceSourceTypeEnum,
  DomainEventTopicEnum,
  PosOrderStatusEnum,
  SavedFilterTargetScopeEnum,
  SavedFilterVisibilityScopeEnum,
} from 'src/common/enum';
import { BotSequenceSubscriptionStatusEnum } from 'src/common/enum/bot-automation.enum';
import { RealtimeEmitterService } from 'src/common/websocket/realtime-emitter.service';
import { SOCKET_CONFIG } from 'src/config/websocket/socket.config';
import {
  CreateAutomationRuleDto,
  CreateSavedFilterViewDto,
  DryRunAutomationRuleDto,
  PreviewSavedFilterViewDto,
  PromoteFilterViewToRuleDto,
  QueryAutomationTracesDto,
  UpdateAutomationRuleDto,
  UpdateSavedFilterViewDto,
} from 'src/dto/automation-orchestration/automation-orchestration.dto';
import { AiAgentConnectionEntity } from 'src/entity/ai-agent-connection.entity';
import {
  AutomationExecutionTraceEntity,
  AutomationTraceActionResultItem,
} from 'src/entity/automation-execution-trace.entity';
import {
  AutomationConditionGroup,
  AutomationRuleEntity,
  AutomationRuleTriggerFilter,
} from 'src/entity/automation-rule.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { TagWorkflowActionItem } from 'src/entity/custom-tag.entity';
import { CustomerProfileEntity } from 'src/entity/customer-profile.entity';
import { PosOrderEntity } from 'src/entity/pos-order.entity';
import { SavedFilterViewEntity } from 'src/entity/saved-filter-view.entity';
import { AiAgentBridgeService } from 'src/modules/ai-agent-bridge/services/ai-agent-bridge.service';
import { BotDagExecutorService } from 'src/modules/bot-automation/services/bot-dag-executor.service';
import { BotSequence24hService } from 'src/modules/bot-automation/services/bot-sequence-24h.service';
import { ZaloZnsFallbackService } from 'src/modules/bot-automation/services/zalo-zns-fallback.service';
import { ConversationTaggingService } from 'src/modules/tags/services/conversation-tagging.service';
import { TagActionWorkflowExecutor } from 'src/modules/tags/services/tag-action-workflow.executor';
import { Repository } from 'typeorm';

import { AutomationArbitrationService } from './automation-arbitration.service';
import {
  ContentEvaluationContext,
  ContentSignalExtractorService,
} from './content-signal-extractor.service';

@Injectable()
export class AutomationRuleEngineService {
  private readonly logger = new Logger(AutomationRuleEngineService.name);

  constructor(
    @InjectRepository(AutomationRuleEntity)
    private readonly ruleRepo: Repository<AutomationRuleEntity>,
    @InjectRepository(AutomationExecutionTraceEntity)
    private readonly traceRepo: Repository<AutomationExecutionTraceEntity>,
    @InjectRepository(SavedFilterViewEntity)
    private readonly filterViewRepo: Repository<SavedFilterViewEntity>,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(PosOrderEntity)
    private readonly orderRepo: Repository<PosOrderEntity>,
    @InjectRepository(CustomerProfileEntity)
    private readonly customerRepo: Repository<CustomerProfileEntity>,
    @InjectRepository(AiAgentConnectionEntity)
    private readonly aiConnectionRepo: Repository<AiAgentConnectionEntity>,
    @InjectRedis()
    private readonly redis: Redis,
    private readonly arbitrationService: AutomationArbitrationService,
    private readonly signalExtractor: ContentSignalExtractorService,
    private readonly tagWorkflowExecutor: TagActionWorkflowExecutor,
    private readonly conversationTaggingService: ConversationTaggingService,
    private readonly botDagExecutor: BotDagExecutorService,
    private readonly botSequenceService: BotSequence24hService,
    private readonly zaloZnsService: ZaloZnsFallbackService,
    private readonly aiAgentBridgeService: AiAgentBridgeService,
    private readonly realtimeEmitter: RealtimeEmitterService,
  ) {}

  // ============================================================================
  // 1. AUTOMATION RULES CRUD + STATIC LOOP VALIDATION + DRY-RUN
  // ============================================================================

  public async listRules(
    shopId: string,
    domainGroup?: AutomationDomainGroupEnum,
  ): Promise<AutomationRuleEntity[]> {
    return this.ruleRepo.find({
      where: domainGroup ? { shopId, domainGroup } : { shopId },
      order: { priority: 'ASC', updatedAt: 'DESC' },
    });
  }

  public async createRule(
    shopId: string,
    actorUserId: string,
    dto: CreateAutomationRuleDto,
  ): Promise<AutomationRuleEntity> {
    const normalizedCode = dto.code.trim().toUpperCase();
    const existing = await this.ruleRepo.findOne({
      where: { shopId, code: normalizedCode },
      select: ['id'],
    });
    if (existing) {
      throw new ConflictException(`Mã luật tự động hóa "${normalizedCode}" đã tồn tại`);
    }

    this.validateRuleSafetyOrThrow(
      dto.triggerTopic,
      dto.triggerFilterJson,
      dto.conditionsJson,
      dto.actionsJson,
    );

    const rule = this.ruleRepo.create({
      shopId,
      code: normalizedCode,
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      domainGroup: dto.domainGroup,
      triggerTopic: dto.triggerTopic,
      triggerFilterJson: dto.triggerFilterJson || null,
      conditionsJson: dto.conditionsJson || null,
      actionsJson: dto.actionsJson || [],
      priority: dto.priority ?? 100,
      cooldownSeconds: dto.cooldownSeconds ?? 0,
      bypassHumanOverride: Boolean(dto.bypassHumanOverride),
      isActive: dto.isActive ?? true,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });

    return this.ruleRepo.save(rule);
  }

  public async updateRule(
    shopId: string,
    ruleId: string,
    actorUserId: string,
    dto: UpdateAutomationRuleDto,
  ): Promise<AutomationRuleEntity> {
    const rule = await this.ruleRepo.findOne({ where: { id: ruleId, shopId } });
    if (!rule) {
      throw new NotFoundException('AUTOMATION_RULE_NOT_FOUND');
    }

    const nextTriggerTopic = dto.triggerTopic ?? rule.triggerTopic;
    const nextTriggerFilter =
      dto.triggerFilterJson !== undefined ? dto.triggerFilterJson : rule.triggerFilterJson;
    const nextConditions =
      dto.conditionsJson !== undefined ? dto.conditionsJson : rule.conditionsJson;
    const nextActions = dto.actionsJson !== undefined ? dto.actionsJson : rule.actionsJson;

    this.validateRuleSafetyOrThrow(
      nextTriggerTopic,
      nextTriggerFilter,
      nextConditions,
      nextActions,
    );

    if (dto.name !== undefined) rule.name = dto.name.trim();
    if (dto.description !== undefined) rule.description = dto.description?.trim() || null;
    if (dto.domainGroup !== undefined) rule.domainGroup = dto.domainGroup;
    rule.triggerTopic = nextTriggerTopic;
    rule.triggerFilterJson = nextTriggerFilter;
    rule.conditionsJson = nextConditions;
    rule.actionsJson = nextActions;
    if (dto.priority !== undefined) rule.priority = dto.priority;
    if (dto.cooldownSeconds !== undefined) rule.cooldownSeconds = dto.cooldownSeconds;
    if (dto.bypassHumanOverride !== undefined) rule.bypassHumanOverride = dto.bypassHumanOverride;
    if (dto.isActive !== undefined) rule.isActive = dto.isActive;
    rule.updatedBy = actorUserId;

    return this.ruleRepo.save(rule);
  }

  public async deleteRule(
    shopId: string,
    ruleId: string,
  ): Promise<{ deleted: boolean; id: string }> {
    const rule = await this.ruleRepo.findOne({ where: { id: ruleId, shopId } });
    if (!rule) {
      throw new NotFoundException('AUTOMATION_RULE_NOT_FOUND');
    }
    await this.ruleRepo.remove(rule);
    return { deleted: true, id: ruleId };
  }

  public async dryRunRule(
    shopId: string,
    ruleId: string,
    dto: DryRunAutomationRuleDto,
  ): Promise<{
    ruleId: string;
    ruleName: string;
    wouldTrigger: boolean;
    arbitrationDecision: AutomationDecisionStatusEnum;
    arbitrationReason?: string;
    matchedTriggerFilter: boolean;
    matchedConditions: boolean;
    plannedActions: Array<{ actionId: string; actionType: string }>;
  }> {
    const rule = await this.ruleRepo.findOne({ where: { id: ruleId, shopId } });
    if (!rule) {
      throw new NotFoundException('AUTOMATION_RULE_NOT_FOUND');
    }

    let conversation: ConversationEntity | null = null;
    if (dto.conversationId) {
      conversation = await this.conversationRepo.findOne({
        where: { id: dto.conversationId, shopId },
      });
    }

    const sampleText = dto.sampleMessageText ?? conversation?.lastMessage ?? '';
    const extractedSignals = this.signalExtractor.extractSignalsFromText(sampleText);

    const evalContext: ContentEvaluationContext = {
      messageText: sampleText,
      channelId: conversation?.channelIntegrationId || null,
      channelType: conversation?.channelType || null,
      interactionType: conversation?.interactionType || 'INBOX',
      activeTagIds: conversation?.activeTagIdsJson || [],
      hasPhoneCollected: Boolean(
        conversation?.hasPhoneCollected || extractedSignals.hasPhonePattern,
      ),
      hasOrderCreated: Boolean(conversation?.hasOrderCreated),
      supportStatus: conversation?.supportStatus || null,
      aiHandlingMode: conversation?.aiHandlingMode || null,
      orderStatus: dto.sampleOrderStatus || null,
      contentSignals: extractedSignals,
    };

    const matchedTriggerFilter = this.matchesTriggerFilter(rule.triggerFilterJson, {
      channelId: evalContext.channelId,
      interactionType: evalContext.interactionType,
      activeTagIds: evalContext.activeTagIds,
      messageText: sampleText,
      toOrderStatus: dto.sampleOrderStatus,
      hasPhoneCollected: evalContext.hasPhoneCollected,
    });

    const matchedConditions = this.signalExtractor.evaluateConditionGroup(
      rule.conditionsJson,
      evalContext,
    );

    const arbitration = await this.arbitrationService.evaluateArbitrationGate({
      shopId,
      conversationId: conversation?.id || null,
      ruleId: rule.id,
      activeTagIds: evalContext.activeTagIds,
      targetEngine: this.resolveRuleTargetEngine(rule),
      bypassHumanOverride: rule.bypassHumanOverride,
    });

    const plannedActions = (rule.actionsJson || [])
      .filter((a) => a && a.isEnabled !== false)
      .map((a) => ({ actionId: a.id, actionType: a.actionType }));

    return {
      ruleId: rule.id,
      ruleName: rule.name,
      wouldTrigger: matchedTriggerFilter && matchedConditions && arbitration.allowed,
      arbitrationDecision: arbitration.decisionStatus,
      arbitrationReason: arbitration.reason,
      matchedTriggerFilter,
      matchedConditions,
      plannedActions,
    };
  }

  /**
   * Kiểm tra tĩnh khi lưu luật để chặn vòng lặp trực tiếp (Tag A kích hoạt -> tự gắn lại Tag A)
   * và chặn Regex không an toàn gây ReDoS trong AST điều kiện.
   */
  private validateRuleSafetyOrThrow(
    triggerTopic: DomainEventTopicEnum,
    triggerFilter: AutomationRuleTriggerFilter | null | undefined,
    conditions: AutomationConditionGroup | null | undefined,
    actions: TagWorkflowActionItem[],
  ): void {
    if (
      triggerTopic === DomainEventTopicEnum.TAG_ASSIGNED &&
      Array.isArray(triggerFilter?.tagIds) &&
      triggerFilter.tagIds.length > 0
    ) {
      const triggerTagSet = new Set(triggerFilter.tagIds);
      for (const action of actions || []) {
        if (action.actionType === 'AUTO_ADD_OR_REMOVE_TAGS') {
          const selfLoopTag = (action.addTagIds || []).find((id) => triggerTagSet.has(id));
          if (selfLoopTag) {
            throw new BadRequestException(
              `Phát hiện vòng lặp trực tiếp: Luật kích hoạt bởi Tag "${selfLoopTag}" không thể tự gắn lại chính Tag đó.`,
            );
          }
        }
      }
    }

    this.validateConditionGroupRegexesOrThrow(conditions, 0);
  }

  private validateConditionGroupRegexesOrThrow(
    group: AutomationConditionGroup | null | undefined,
    depth: number,
  ): void {
    if (!group) return;
    if (depth > 2) {
      throw new BadRequestException('Cây điều kiện bộ lọc chỉ hỗ trợ tối đa 2 cấp lồng nhau');
    }
    for (const leaf of group.conditions || []) {
      if (leaf.operator === 'REGEX_SAFE') {
        const res = this.signalExtractor.validateSafeRegex(String(leaf.value ?? ''));
        if (!res.isValid) {
          throw new BadRequestException(res.reason || 'Regex không hợp lệ');
        }
      }
    }
    for (const child of group.groups || []) {
      this.validateConditionGroupRegexesOrThrow(child, depth + 1);
    }
  }

  // ============================================================================
  // 2. EXECUTION TRACES, REPLAY, OVERVIEW & ORDER-STATUS MATRIX
  // ============================================================================

  public async listExecutionTraces(
    shopId: string,
    query: QueryAutomationTracesDto,
  ): Promise<{
    items: AutomationExecutionTraceEntity[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit || 30)));

    const qb = this.traceRepo
      .createQueryBuilder('trace')
      .where('trace.shop_id = :shopId', { shopId });

    if (query.sourceType) {
      qb.andWhere('trace.source_type = :sourceType', { sourceType: query.sourceType });
    }
    if (query.decisionStatus) {
      qb.andWhere('trace.decision_status = :decisionStatus', {
        decisionStatus: query.decisionStatus,
      });
    }
    if (query.correlationId) {
      qb.andWhere('trace.correlation_id = :correlationId', {
        correlationId: query.correlationId.trim(),
      });
    }
    if (query.conversationId) {
      qb.andWhere('trace.conversation_id = :conversationId', {
        conversationId: query.conversationId.trim(),
      });
    }
    if (query.orderId) {
      qb.andWhere('trace.order_id = :orderId', { orderId: query.orderId.trim() });
    }

    const [items, total] = await qb
      .orderBy('trace.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return { items, total, page, limit };
  }

  public async replayExecutionTrace(
    shopId: string,
    traceId: string,
    actorUserId: string,
  ): Promise<{
    replayedTraceId: string;
    newCorrelationId: string;
    decisionStatus: AutomationDecisionStatusEnum;
    actionResults: AutomationTraceActionResultItem[];
  }> {
    const trace = await this.traceRepo.findOne({ where: { id: traceId, shopId } });
    if (!trace) {
      throw new NotFoundException('AUTOMATION_TRACE_NOT_FOUND');
    }

    if (trace.sourceType !== AutomationTraceSourceTypeEnum.RULE) {
      throw new BadRequestException(
        'Chỉ hỗ trợ chạy lại (replay) cho bản ghi thuộc Automation Rule',
      );
    }

    const rule = await this.ruleRepo.findOne({ where: { id: trace.sourceId, shopId } });
    if (!rule) {
      throw new NotFoundException('AUTOMATION_RULE_NOT_FOUND');
    }

    const conv = trace.conversationId
      ? await this.conversationRepo.findOne({
          where: { id: trace.conversationId, shopId },
        })
      : null;

    if (!conv) {
      throw new BadRequestException('Không tìm thấy hội thoại gốc để chạy lại bản ghi');
    }

    const newCorrelationId = `replay_${crypto.randomUUID().slice(0, 12)}`;
    const startedAt = Date.now();
    const actionResults = await this.tagWorkflowExecutor.executeActionList({
      shopId,
      conversation: conv,
      actions: rule.actionsJson || [],
      sourceLabel: `${rule.name} (Replay)`,
      sourceSlug: `RULE_REPLAY:${rule.code}`,
      trigger: 'CUSTOM_EVENT',
      actorUserId,
      recursionDepth: 0,
      orderId: trace.orderId,
      correlationId: newCorrelationId,
    });

    const hasFailed = actionResults.some((item) => item.status === 'FAILED');
    const decisionStatus = hasFailed
      ? AutomationDecisionStatusEnum.PARTIAL_FAILED
      : AutomationDecisionStatusEnum.EXECUTED;

    await this.recordTrace({
      shopId,
      correlationId: newCorrelationId,
      triggerTopic: trace.triggerTopic,
      sourceType: AutomationTraceSourceTypeEnum.RULE,
      sourceId: rule.id,
      sourceName: `${rule.name} [Replay]`,
      conversationId: conv.id,
      orderId: trace.orderId,
      customerId: conv.customerId,
      decisionStatus,
      recursionDepth: 0,
      durationMs: Date.now() - startedAt,
      inputSnapshot: { replayedFromTraceId: trace.id, actorUserId },
      actionResults,
    });

    return {
      replayedTraceId: trace.id,
      newCorrelationId,
      decisionStatus,
      actionResults,
    };
  }

  public async getAutomationOverview(shopId: string): Promise<{
    totalRules: number;
    activeRules: number;
    totalSavedFilterViews: number;
    onlineAiAgents: number;
    totalAiAgents: number;
    tracesLast24h: {
      total: number;
      executed: number;
      blockedHumanOverride: number;
      blockedTagGate: number;
      abortedLoop: number;
      failed: number;
    };
    governanceConfig: Awaited<ReturnType<AutomationArbitrationService['getGovernanceConfig']>>;
  }> {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [
      totalRules,
      activeRules,
      totalSavedFilterViews,
      aiAgents,
      recentTraces,
      governanceConfig,
    ] = await Promise.all([
      this.ruleRepo.count({ where: { shopId } }),
      this.ruleRepo.count({ where: { shopId, isActive: true } }),
      this.filterViewRepo.count({ where: { shopId, isActive: true } }),
      this.aiConnectionRepo.find({ where: { shopId }, select: ['id', 'status'] }),
      this.traceRepo
        .createQueryBuilder('t')
        .select('t.decision_status', 'decisionStatus')
        .addSelect('COUNT(*)', 'cnt')
        .where('t.shop_id = :shopId', { shopId })
        .andWhere('t.created_at >= :since24h', { since24h })
        .groupBy('t.decision_status')
        .getRawMany<{ decisionStatus: AutomationDecisionStatusEnum; cnt: string }>(),
      this.arbitrationService.getGovernanceConfig(shopId),
    ]);

    const stats = {
      total: 0,
      executed: 0,
      blockedHumanOverride: 0,
      blockedTagGate: 0,
      abortedLoop: 0,
      failed: 0,
    };

    for (const row of recentTraces) {
      const count = Number(row.cnt || 0);
      stats.total += count;
      if (row.decisionStatus === AutomationDecisionStatusEnum.EXECUTED) {
        stats.executed += count;
      } else if (row.decisionStatus === AutomationDecisionStatusEnum.BLOCKED_HUMAN_OVERRIDE) {
        stats.blockedHumanOverride += count;
      } else if (row.decisionStatus === AutomationDecisionStatusEnum.BLOCKED_TAG_GATE) {
        stats.blockedTagGate += count;
      } else if (row.decisionStatus === AutomationDecisionStatusEnum.ABORTED_LOOP_DETECTED) {
        stats.abortedLoop += count;
      } else if (
        row.decisionStatus === AutomationDecisionStatusEnum.FAILED ||
        row.decisionStatus === AutomationDecisionStatusEnum.PARTIAL_FAILED
      ) {
        stats.failed += count;
      }
    }

    return {
      totalRules,
      activeRules,
      totalSavedFilterViews,
      onlineAiAgents: aiAgents.filter((a) => a.status === 'ONLINE').length,
      totalAiAgents: aiAgents.length,
      tracesLast24h: stats,
      governanceConfig,
    };
  }

  public async getOrderStatusTagMap(shopId: string): Promise<{
    statuses: PosOrderStatusEnum[];
    mapping: Record<string, unknown>;
  }> {
    const config = await this.arbitrationService.getGovernanceConfig(shopId);
    return {
      statuses: Object.values(PosOrderStatusEnum),
      mapping: config.orderStatusToTagMappingJson,
    };
  }

  // ============================================================================
  // 3. SAVED FILTER VIEWS (F15.9) CRUD + PREVIEW + PROMOTE TO RULE
  // ============================================================================

  public async listSavedFilterViews(
    shopId: string,
    actorUserId: string,
    targetScope?: SavedFilterTargetScopeEnum,
  ): Promise<SavedFilterViewEntity[]> {
    const qb = this.filterViewRepo
      .createQueryBuilder('fv')
      .where('fv.shop_id = :shopId', { shopId })
      .andWhere('fv.is_active = :isActive', { isActive: true })
      .andWhere('(fv.visibility_scope IN (:...sharedScopes) OR fv.owner_user_id = :actorUserId)', {
        sharedScopes: [
          SavedFilterVisibilityScopeEnum.SHOP_GLOBAL,
          SavedFilterVisibilityScopeEnum.TEAM,
        ],
        actorUserId,
      });

    if (targetScope) {
      qb.andWhere('fv.target_scope = :targetScope', { targetScope });
    }

    return qb
      .orderBy('fv.is_pinned_to_tab_bar', 'DESC')
      .addOrderBy('fv.sort_order', 'ASC')
      .getMany();
  }

  public async createSavedFilterView(
    shopId: string,
    actorUserId: string,
    dto: CreateSavedFilterViewDto,
  ): Promise<SavedFilterViewEntity> {
    this.validateConditionGroupRegexesOrThrow(dto.filterAstJson, 0);
    if (dto.contentMatcherConfigJson?.safeRegexPattern) {
      const check = this.signalExtractor.validateSafeRegex(
        dto.contentMatcherConfigJson.safeRegexPattern,
      );
      if (!check.isValid) {
        throw new BadRequestException(check.reason || 'Regex không hợp lệ');
      }
    }

    const view = this.filterViewRepo.create({
      shopId,
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      targetScope: dto.targetScope,
      visibilityScope: dto.visibilityScope,
      ownerUserId: actorUserId,
      targetTeamCode: dto.targetTeamCode?.trim() || null,
      iconName: dto.iconName || 'Filter',
      colorOklch: dto.colorOklch || 'oklch(0.62 0.19 259)',
      isPinnedToTabBar: Boolean(dto.isPinnedToTabBar),
      sortOrder: dto.sortOrder ?? 0,
      filterAstJson: dto.filterAstJson,
      contentMatcherConfigJson: dto.contentMatcherConfigJson || null,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });

    return this.filterViewRepo.save(view);
  }

  public async updateSavedFilterView(
    shopId: string,
    viewId: string,
    actorUserId: string,
    dto: UpdateSavedFilterViewDto,
  ): Promise<SavedFilterViewEntity> {
    const view = await this.filterViewRepo.findOne({ where: { id: viewId, shopId } });
    if (!view) {
      throw new NotFoundException('SAVED_FILTER_VIEW_NOT_FOUND');
    }

    if (dto.filterAstJson !== undefined) {
      this.validateConditionGroupRegexesOrThrow(dto.filterAstJson, 0);
      view.filterAstJson = dto.filterAstJson;
    }

    if (dto.contentMatcherConfigJson !== undefined) {
      if (dto.contentMatcherConfigJson?.safeRegexPattern) {
        const check = this.signalExtractor.validateSafeRegex(
          dto.contentMatcherConfigJson.safeRegexPattern,
        );
        if (!check.isValid) {
          throw new BadRequestException(check.reason || 'Regex không hợp lệ');
        }
      }
      view.contentMatcherConfigJson = dto.contentMatcherConfigJson;
    }

    if (dto.name !== undefined) view.name = dto.name.trim();
    if (dto.description !== undefined) view.description = dto.description?.trim() || null;
    if (dto.visibilityScope !== undefined) view.visibilityScope = dto.visibilityScope;
    if (dto.targetTeamCode !== undefined) view.targetTeamCode = dto.targetTeamCode;
    if (dto.iconName !== undefined) view.iconName = dto.iconName;
    if (dto.colorOklch !== undefined) view.colorOklch = dto.colorOklch;
    if (dto.isPinnedToTabBar !== undefined) view.isPinnedToTabBar = dto.isPinnedToTabBar;
    if (dto.sortOrder !== undefined) view.sortOrder = dto.sortOrder;
    if (dto.isActive !== undefined) view.isActive = dto.isActive;
    view.updatedBy = actorUserId;

    return this.filterViewRepo.save(view);
  }

  public async deleteSavedFilterView(
    shopId: string,
    viewId: string,
  ): Promise<{ deleted: boolean; id: string }> {
    const view = await this.filterViewRepo.findOne({ where: { id: viewId, shopId } });
    if (!view) {
      throw new NotFoundException('SAVED_FILTER_VIEW_NOT_FOUND');
    }
    await this.filterViewRepo.remove(view);
    return { deleted: true, id: viewId };
  }

  public async previewFilterViewCount(
    shopId: string,
    dto: PreviewSavedFilterViewDto,
  ): Promise<{
    scannedCount: number;
    matchedCount: number;
    sampleIds: string[];
  }> {
    this.validateConditionGroupRegexesOrThrow(dto.filterAstJson, 0);
    if (dto.contentMatcherConfigJson?.safeRegexPattern) {
      const check = this.signalExtractor.validateSafeRegex(
        dto.contentMatcherConfigJson.safeRegexPattern,
      );
      if (!check.isValid) {
        throw new BadRequestException(check.reason || 'Regex không hợp lệ');
      }
    }

    if (dto.targetScope === SavedFilterTargetScopeEnum.ORDERS) {
      const orders = await this.orderRepo.find({
        where: { shopId },
        order: { updatedAt: 'DESC' },
        take: 250,
      });
      const matched = orders.filter((order) =>
        this.signalExtractor.evaluateConditionGroup(dto.filterAstJson, {
          orderStatus: order.status,
          orderTotalAmount: Number(order.subtotalAmount || 0),
          activeTagIds: order.orderTagsJson || [],
        }),
      );
      return {
        scannedCount: orders.length,
        matchedCount: matched.length,
        sampleIds: matched.slice(0, 10).map((o) => o.id),
      };
    }

    const conversations = await this.conversationRepo.find({
      where: { shopId },
      order: { lastMessageAt: 'DESC' },
      take: 250,
    });

    const matchedConversations = conversations.filter((conv) => {
      const evalCtx: ContentEvaluationContext = {
        messageText: conv.lastMessage || '',
        channelId: conv.channelIntegrationId,
        channelType: conv.channelType,
        interactionType: conv.interactionType,
        activeTagIds: conv.activeTagIdsJson || [],
        hasPhoneCollected: conv.hasPhoneCollected,
        hasOrderCreated: conv.hasOrderCreated,
        supportStatus: conv.supportStatus,
        aiHandlingMode: conv.aiHandlingMode,
        contentSignals: conv.contentSignalsJson,
      };
      return (
        this.signalExtractor.evaluateConditionGroup(dto.filterAstJson, evalCtx) &&
        this.signalExtractor.matchesContentMatcherConfig(dto.contentMatcherConfigJson, evalCtx)
      );
    });

    return {
      scannedCount: conversations.length,
      matchedCount: matchedConversations.length,
      sampleIds: matchedConversations.slice(0, 10).map((c) => c.id),
    };
  }

  public async promoteFilterViewToRule(
    shopId: string,
    viewId: string,
    actorUserId: string,
    dto: PromoteFilterViewToRuleDto,
  ): Promise<{ rule: AutomationRuleEntity; filterView: SavedFilterViewEntity }> {
    const view = await this.filterViewRepo.findOne({ where: { id: viewId, shopId } });
    if (!view) {
      throw new NotFoundException('SAVED_FILTER_VIEW_NOT_FOUND');
    }

    const rule = await this.createRule(shopId, actorUserId, {
      code: dto.code,
      name: dto.name?.trim() || `Tự động từ bộ lọc: ${view.name}`,
      description: `Chuyển đổi tự động từ bộ lọc "${view.name}"`,
      domainGroup: AutomationDomainGroupEnum.CONTENT_MODERATION,
      triggerTopic: dto.triggerTopic,
      conditionsJson: view.filterAstJson,
      actionsJson: dto.actionsJson,
      isActive: true,
    });

    rule.sourceFilterViewId = view.id;
    const savedRule = await this.ruleRepo.save(rule);

    view.linkedAutomationRuleId = savedRule.id;
    view.updatedBy = actorUserId;
    const savedView = await this.filterViewRepo.save(view);

    return { rule: savedRule, filterView: savedView };
  }

  // ============================================================================
  // 4. REALTIME DOMAIN EVENT SUBSCRIBERS & ORDER-STATUS <-> TAG SYNC
  // ============================================================================

  @OnEvent(DomainEventTopicEnum.CHAT_MESSAGE_INBOUND, { async: true })
  public async onChatMessageInbound(payload: {
    shopId: string;
    conversationId: string;
    content?: string;
    messageType?: string;
    isHistoricalBackfill?: boolean;
    context?: AutomationExecutionContext;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || payload.isHistoricalBackfill) return;
    await this.dispatchRulesForTopic({
      shopId: payload.shopId,
      triggerTopic: DomainEventTopicEnum.CHAT_MESSAGE_INBOUND,
      conversationId: payload.conversationId,
      messageText: payload.content || '',
      rawSnapshot: payload as unknown as Record<string, unknown>,
      context: payload.context,
    });
  }

  @OnEvent(DomainEventTopicEnum.TAG_ASSIGNED, { async: true })
  public async onTagAssigned(payload: {
    shopId: string;
    conversationId: string;
    tagId: string;
    actorUserId?: string;
    context?: AutomationExecutionContext;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId) return;
    await this.dispatchRulesForTopic({
      shopId: payload.shopId,
      triggerTopic: DomainEventTopicEnum.TAG_ASSIGNED,
      conversationId: payload.conversationId,
      triggerTagId: payload.tagId,
      actorUserId: payload.actorUserId,
      rawSnapshot: payload as unknown as Record<string, unknown>,
      context: payload.context,
    });
  }

  @OnEvent(DomainEventTopicEnum.TAG_REMOVED, { async: true })
  public async onTagRemoved(payload: {
    shopId: string;
    conversationId: string;
    tagId: string;
    actorUserId?: string;
    context?: AutomationExecutionContext;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId) return;
    await this.dispatchRulesForTopic({
      shopId: payload.shopId,
      triggerTopic: DomainEventTopicEnum.TAG_REMOVED,
      conversationId: payload.conversationId,
      triggerTagId: payload.tagId,
      actorUserId: payload.actorUserId,
      rawSnapshot: payload as unknown as Record<string, unknown>,
      context: payload.context,
    });
  }

  @OnEvent(DomainEventTopicEnum.POS_DRAFT_CREATED, { async: true })
  public async onPosDraftCreated(payload: {
    shopId: string;
    orderId: string;
    conversationId?: string | null;
    totalAmount?: number;
    actorUserId?: string;
  }): Promise<void> {
    if (!payload.shopId) return;
    await this.syncOrderStatusToTagsAndAutomation(
      payload.shopId,
      payload.orderId,
      PosOrderStatusEnum.DRAFT,
      payload.conversationId,
      payload.actorUserId,
    );
    await this.dispatchRulesForTopic({
      shopId: payload.shopId,
      triggerTopic: DomainEventTopicEnum.POS_DRAFT_CREATED,
      conversationId: payload.conversationId || undefined,
      orderId: payload.orderId,
      toOrderStatus: PosOrderStatusEnum.DRAFT,
      orderTotalAmount: payload.totalAmount,
      actorUserId: payload.actorUserId,
      rawSnapshot: payload as unknown as Record<string, unknown>,
    });
  }

  @OnEvent(DomainEventTopicEnum.POS_ORDER_CREATED, { async: true })
  public async onPosOrderCreated(payload: {
    shopId: string;
    orderId: string;
    conversationId?: string | null;
    status?: PosOrderStatusEnum;
    totalAmount?: number;
    actorUserId?: string;
  }): Promise<void> {
    if (!payload.shopId) return;
    const status = payload.status || PosOrderStatusEnum.CONFIRMED;
    await this.syncOrderStatusToTagsAndAutomation(
      payload.shopId,
      payload.orderId,
      status,
      payload.conversationId,
      payload.actorUserId,
    );
    await this.dispatchRulesForTopic({
      shopId: payload.shopId,
      triggerTopic: DomainEventTopicEnum.POS_ORDER_CREATED,
      conversationId: payload.conversationId || undefined,
      orderId: payload.orderId,
      toOrderStatus: status,
      orderTotalAmount: payload.totalAmount,
      actorUserId: payload.actorUserId,
      rawSnapshot: payload as unknown as Record<string, unknown>,
    });
  }

  @OnEvent(DomainEventTopicEnum.POS_VIETQR_PAID, { async: true })
  public async onPosVietQrPaid(payload: {
    shopId: string;
    orderId: string;
    conversationId?: string | null;
    amount?: number;
    paidAmountVnd?: number;
  }): Promise<void> {
    if (!payload.shopId) return;
    await this.dispatchRulesForTopic({
      shopId: payload.shopId,
      triggerTopic: DomainEventTopicEnum.POS_VIETQR_PAID,
      conversationId: payload.conversationId || undefined,
      orderId: payload.orderId,
      orderTotalAmount: payload.paidAmountVnd ?? payload.amount,
      rawSnapshot: payload as unknown as Record<string, unknown>,
    });
  }

  @OnEvent(DomainEventTopicEnum.OMS_ORDER_STATUS_CHANGED, { async: true })
  public async onOmsOrderStatusChanged(payload: {
    shopId: string;
    orderId: string;
    conversationId?: string | null;
    fromStatus?: PosOrderStatusEnum;
    toStatus: PosOrderStatusEnum;
    actorUserId?: string;
  }): Promise<void> {
    if (!payload.shopId || !payload.orderId) return;
    await this.syncOrderStatusToTagsAndAutomation(
      payload.shopId,
      payload.orderId,
      payload.toStatus,
      payload.conversationId,
      payload.actorUserId,
    );
    await this.dispatchRulesForTopic({
      shopId: payload.shopId,
      triggerTopic: DomainEventTopicEnum.OMS_ORDER_STATUS_CHANGED,
      conversationId: payload.conversationId || undefined,
      orderId: payload.orderId,
      fromOrderStatus: payload.fromStatus,
      toOrderStatus: payload.toStatus,
      actorUserId: payload.actorUserId,
      rawSnapshot: payload as unknown as Record<string, unknown>,
    });
  }

  @OnEvent(DomainEventTopicEnum.CARRIER_DELIVERY_FAILED, { async: true })
  public async onCarrierDeliveryFailed(payload: {
    shopId: string;
    orderId: string;
    conversationId?: string | null;
  }): Promise<void> {
    if (!payload.shopId) return;
    await this.syncOrderStatusToTagsAndAutomation(
      payload.shopId,
      payload.orderId,
      PosOrderStatusEnum.DELIVERY_FAILED_RESCUE,
      payload.conversationId,
    );
    await this.dispatchRulesForTopic({
      shopId: payload.shopId,
      triggerTopic: DomainEventTopicEnum.CARRIER_DELIVERY_FAILED,
      conversationId: payload.conversationId || undefined,
      orderId: payload.orderId,
      toOrderStatus: PosOrderStatusEnum.DELIVERY_FAILED_RESCUE,
      rawSnapshot: payload as unknown as Record<string, unknown>,
    });
  }

  @OnEvent(DomainEventTopicEnum.OMS_COD_BATCH_RECONCILED, { async: true })
  public async onOmsCodBatchReconciled(payload: {
    shopId: string;
    orderIds?: string[];
  }): Promise<void> {
    if (!payload.shopId) return;
    await this.dispatchRulesForTopic({
      shopId: payload.shopId,
      triggerTopic: DomainEventTopicEnum.OMS_COD_BATCH_RECONCILED,
      toOrderStatus: PosOrderStatusEnum.DELIVERED_RECONCILED,
      rawSnapshot: payload as unknown as Record<string, unknown>,
    });
  }

  // ============================================================================
  // 5. CROSS-MODULE ACTION BRIDGE LISTENERS (FROM TagActionWorkflowExecutor)
  // ============================================================================

  @OnEvent('automation.action.trigger_bot_flow', { async: true })
  public async handleActionTriggerBotFlow(payload: {
    shopId: string;
    conversationId: string;
    flowId: string;
    startNodeId?: string;
    recursionDepth?: number;
  }): Promise<void> {
    try {
      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv) return;

      const gate = await this.arbitrationService.evaluateArbitrationGate({
        shopId: payload.shopId,
        conversationId: conv.id,
        activeTagIds: conv.activeTagIdsJson,
        targetEngine: 'BOT',
        recursionDepth: payload.recursionDepth ?? 0,
      });
      if (!gate.allowed) return;

      await this.botDagExecutor.executeFlowFromNode({
        shopId: payload.shopId,
        flowId: payload.flowId,
        conversationId: conv.id,
        startNodeId: payload.startNodeId,
        inboundText: conv.lastMessage || undefined,
      });
    } catch (err) {
      this.logger.warn(`Failed automation.action.trigger_bot_flow: ${String(err)}`);
    }
  }

  @OnEvent('automation.action.enroll_bot_sequence', { async: true })
  public async handleActionEnrollBotSequence(payload: {
    shopId: string;
    conversationId: string;
    customerId?: string | null;
    flowId: string;
    actorUserId?: string;
  }): Promise<void> {
    try {
      await this.botSequenceService.enrollConversation(
        payload.shopId,
        payload.actorUserId || 'SYSTEM_AUTOMATION',
        {
          flowId: payload.flowId,
          conversationId: payload.conversationId,
          customerId: payload.customerId || undefined,
        },
      );
    } catch (err) {
      this.logger.warn(`Failed automation.action.enroll_bot_sequence: ${String(err)}`);
    }
  }

  @OnEvent('automation.action.cancel_bot_sequence', { async: true })
  public async handleActionCancelBotSequence(payload: {
    shopId: string;
    conversationId: string;
    reason?: string;
  }): Promise<void> {
    try {
      await this.botSequenceService.cancelActiveSequencesForConversation({
        shopId: payload.shopId,
        conversationId: payload.conversationId,
        status: BotSequenceSubscriptionStatusEnum.CANCELLED_ON_TAG_GOAL,
        reason: payload.reason || 'Hủy tự động bởi Automation Orchestrator',
      });
    } catch (err) {
      this.logger.warn(`Failed automation.action.cancel_bot_sequence: ${String(err)}`);
    }
  }

  @OnEvent('automation.action.set_ai_agent_mode', { async: true })
  public async handleActionSetAiAgentMode(payload: {
    shopId: string;
    conversationId: string;
    aiHandlingMode: AiHandlingModeEnum;
  }): Promise<void> {
    try {
      await this.aiAgentBridgeService.updateConversationAiMode(
        payload.shopId,
        payload.conversationId,
        payload.aiHandlingMode,
      );
    } catch (err) {
      this.logger.warn(`Failed automation.action.set_ai_agent_mode: ${String(err)}`);
    }
  }

  @OnEvent('automation.action.dispatch_ai_agent_task', { async: true })
  public async handleActionDispatchAiAgentTask(payload: {
    shopId: string;
    conversationId: string;
    connectionId?: string;
    promptText: string;
  }): Promise<void> {
    try {
      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv) return;

      const gate = await this.arbitrationService.evaluateArbitrationGate({
        shopId: payload.shopId,
        conversationId: conv.id,
        activeTagIds: conv.activeTagIdsJson,
        targetEngine: 'AI',
      });
      if (!gate.allowed) return;

      await this.aiAgentBridgeService.dispatchCopilotDraftRequest(payload.shopId, {
        conversationId: conv.id,
        customerMessageText: payload.promptText,
        customerId: conv.customerId || undefined,
      });
    } catch (err) {
      this.logger.warn(`Failed automation.action.dispatch_ai_agent_task: ${String(err)}`);
    }
  }

  @OnEvent('automation.action.sync_order_tag_and_status', { async: true })
  public async handleActionSyncOrderTagAndStatus(payload: {
    shopId: string;
    conversationId?: string | null;
    orderId?: string | null;
    orderTagLabels?: string[];
    targetOrderStatus?: PosOrderStatusEnum;
  }): Promise<void> {
    try {
      const order = payload.orderId
        ? await this.orderRepo.findOne({ where: { id: payload.orderId, shopId: payload.shopId } })
        : payload.conversationId
          ? await this.orderRepo.findOne({
              where: { conversationId: payload.conversationId, shopId: payload.shopId },
              order: { createdAt: 'DESC' },
            })
          : null;

      if (!order) return;

      const currentTags = new Set<string>(
        Array.isArray(order.orderTagsJson) ? order.orderTagsJson : [],
      );
      for (const label of payload.orderTagLabels || []) {
        if (label?.trim()) currentTags.add(label.trim());
      }

      const nextTags = Array.from(currentTags);
      await this.orderRepo.update(
        { id: order.id, shopId: payload.shopId },
        { orderTagsJson: nextTags },
      );

      if (order.conversationId) {
        this.realtimeEmitter.emitToConversation(
          SOCKET_CONFIG.namespaces.CHAT,
          order.conversationId,
          SOCKET_CONFIG.events.AUTOMATION.ORDER_TAG_SYNCED,
          {
            shopId: payload.shopId,
            orderId: order.id,
            conversationId: order.conversationId,
            orderTags: nextTags,
          },
        );
      }
    } catch (err) {
      this.logger.warn(`Failed automation.action.sync_order_tag_and_status: ${String(err)}`);
    }
  }

  @OnEvent('automation.action.send_zalo_zns_fallback', { async: true })
  public async handleActionSendZaloZnsFallback(payload: {
    shopId: string;
    conversationId: string;
    zaloZnsTemplateId: string;
    znsTemplateData?: Record<string, string | number>;
    messageText: string;
  }): Promise<void> {
    try {
      await this.zaloZnsService.dispatchWith24hZaloZnsFallback({
        shopId: payload.shopId,
        conversationId: payload.conversationId,
        messageText: payload.messageText,
        zaloZnsTemplateId: payload.zaloZnsTemplateId,
        znsTemplateData: payload.znsTemplateData,
      });
    } catch (err) {
      this.logger.warn(`Failed automation.action.send_zalo_zns_fallback: ${String(err)}`);
    }
  }

  // ============================================================================
  // 6. CORE DISPATCH ENGINE & ORDER-STATUS MATRIX SYNC
  // ============================================================================

  private async syncOrderStatusToTagsAndAutomation(
    shopId: string,
    orderId: string,
    toStatus: PosOrderStatusEnum,
    conversationId?: string | null,
    actorUserId = 'SYSTEM_AUTOMATION',
  ): Promise<void> {
    try {
      const config = await this.arbitrationService.getGovernanceConfig(shopId);
      const statusRule = config.orderStatusToTagMappingJson?.[toStatus];
      if (!statusRule || statusRule.isEnabled === false) return;

      const order = await this.orderRepo.findOne({ where: { id: orderId, shopId } });
      const resolvedConversationId = conversationId || order?.conversationId || null;

      if (
        order &&
        Array.isArray(statusRule.orderTagLabels) &&
        statusRule.orderTagLabels.length > 0
      ) {
        const merged = Array.from(
          new Set([...(order.orderTagsJson || []), ...statusRule.orderTagLabels]),
        );
        await this.orderRepo.update({ id: order.id, shopId }, { orderTagsJson: merged });
      }

      if (resolvedConversationId) {
        for (const tagId of statusRule.addTagIds || []) {
          await this.conversationTaggingService
            .toggleConversationTag({
              shopId,
              conversationId: resolvedConversationId,
              tagId,
              actorUserId,
              forceState: 'ADD',
              recursionDepth: 1,
            })
            .catch(() => null);
        }

        for (const tagId of statusRule.removeTagIds || []) {
          await this.conversationTaggingService
            .toggleConversationTag({
              shopId,
              conversationId: resolvedConversationId,
              tagId,
              actorUserId,
              forceState: 'REMOVE',
              recursionDepth: 1,
            })
            .catch(() => null);
        }

        if (statusRule.triggerBotFlowId) {
          await this.botDagExecutor
            .executeFlowFromNode({
              shopId,
              flowId: statusRule.triggerBotFlowId,
              conversationId: resolvedConversationId,
            })
            .catch(() => null);
        }

        if (statusRule.zaloZnsTemplateId) {
          await this.zaloZnsService
            .dispatchWith24hZaloZnsFallback({
              shopId,
              conversationId: resolvedConversationId,
              messageText: `Đơn hàng đã chuyển sang trạng thái ${toStatus}`,
              zaloZnsTemplateId: statusRule.zaloZnsTemplateId,
            })
            .catch(() => null);
        }

        this.realtimeEmitter.emitToConversation(
          SOCKET_CONFIG.namespaces.CHAT,
          resolvedConversationId,
          SOCKET_CONFIG.events.AUTOMATION.ORDER_TAG_SYNCED,
          {
            shopId,
            orderId,
            conversationId: resolvedConversationId,
            status: toStatus,
            addedTagIds: statusRule.addTagIds || [],
            removedTagIds: statusRule.removeTagIds || [],
          },
        );
      }
    } catch (err) {
      this.logger.warn(
        `Failed syncing order status ${toStatus} for order ${orderId}: ${String(err)}`,
      );
    }
  }

  private async dispatchRulesForTopic(params: {
    shopId: string;
    triggerTopic: DomainEventTopicEnum;
    conversationId?: string;
    orderId?: string;
    triggerTagId?: string;
    messageText?: string;
    fromOrderStatus?: PosOrderStatusEnum;
    toOrderStatus?: PosOrderStatusEnum;
    orderTotalAmount?: number;
    actorUserId?: string;
    rawSnapshot?: Record<string, unknown>;
    context?: AutomationExecutionContext;
  }): Promise<void> {
    const activeRules = await this.ruleRepo.find({
      where: {
        shopId: params.shopId,
        triggerTopic: params.triggerTopic,
        isActive: true,
      },
      order: { priority: 'ASC' },
    });

    if (activeRules.length === 0) return;

    const conversation = params.conversationId
      ? await this.conversationRepo.findOne({
          where: { id: params.conversationId, shopId: params.shopId },
        })
      : null;

    const customer = conversation?.customerId
      ? await this.customerRepo.findOne({
          where: { id: conversation.customerId, shopId: params.shopId },
          select: ['id', 'tier'],
        })
      : null;

    const correlationId =
      params.context?.correlationId || `corr_${crypto.randomUUID().slice(0, 12)}`;
    const recursionDepth = params.context?.recursionDepth ?? 0;
    const visitedRuleIds = params.context?.visitedRuleIds || [];

    const evalContext: ContentEvaluationContext = {
      messageText: params.messageText ?? conversation?.lastMessage ?? '',
      channelId: conversation?.channelIntegrationId || null,
      channelType: conversation?.channelType || null,
      interactionType: conversation?.interactionType || 'INBOX',
      activeTagIds: conversation?.activeTagIdsJson || [],
      hasPhoneCollected: Boolean(conversation?.hasPhoneCollected),
      hasOrderCreated: Boolean(conversation?.hasOrderCreated),
      supportStatus: conversation?.supportStatus || null,
      aiHandlingMode: conversation?.aiHandlingMode || null,
      orderStatus: params.toOrderStatus || null,
      orderTotalAmount: params.orderTotalAmount ?? null,
      customerTier: customer?.tier || null,
      contentSignals:
        conversation?.contentSignalsJson ||
        (params.messageText
          ? this.signalExtractor.extractSignalsFromText(params.messageText)
          : null),
    };

    for (const rule of activeRules) {
      const startedAt = Date.now();
      const matchedTrigger = this.matchesTriggerFilter(rule.triggerFilterJson, {
        channelId: evalContext.channelId,
        interactionType: evalContext.interactionType,
        triggerTagId: params.triggerTagId,
        activeTagIds: evalContext.activeTagIds,
        messageText: evalContext.messageText,
        fromOrderStatus: params.fromOrderStatus,
        toOrderStatus: params.toOrderStatus,
        orderTotalAmount: params.orderTotalAmount,
        customerTier: evalContext.customerTier,
        hasPhoneCollected: evalContext.hasPhoneCollected,
      });

      if (!matchedTrigger) continue;

      const matchedConditions = this.signalExtractor.evaluateConditionGroup(
        rule.conditionsJson,
        evalContext,
      );
      if (!matchedConditions) continue;

      const arbitration = await this.arbitrationService.evaluateArbitrationGate({
        shopId: params.shopId,
        conversationId: conversation?.id || null,
        ruleId: rule.id,
        activeTagIds: evalContext.activeTagIds,
        targetEngine: this.resolveRuleTargetEngine(rule),
        bypassHumanOverride: rule.bypassHumanOverride,
        recursionDepth,
        visitedRuleIds,
      });

      if (!arbitration.allowed) {
        await this.recordTrace({
          shopId: params.shopId,
          correlationId,
          triggerTopic: params.triggerTopic,
          sourceType: AutomationTraceSourceTypeEnum.RULE,
          sourceId: rule.id,
          sourceName: rule.name,
          conversationId: conversation?.id || null,
          orderId: params.orderId || null,
          customerId: conversation?.customerId || null,
          decisionStatus: arbitration.decisionStatus,
          recursionDepth,
          durationMs: Date.now() - startedAt,
          inputSnapshot: params.rawSnapshot,
          errorMessage: arbitration.reason || null,
        });
        continue;
      }

      if (rule.cooldownSeconds > 0 && conversation) {
        const cdKey = `automation:rule_cd:${rule.id}:${conversation.id}`;
        const acquired = await this.redis
          .set(cdKey, '1', 'EX', rule.cooldownSeconds, 'NX')
          .catch(() => 'OK');
        if (!acquired) {
          await this.recordTrace({
            shopId: params.shopId,
            correlationId,
            triggerTopic: params.triggerTopic,
            sourceType: AutomationTraceSourceTypeEnum.RULE,
            sourceId: rule.id,
            sourceName: rule.name,
            conversationId: conversation.id,
            orderId: params.orderId || null,
            customerId: conversation.customerId,
            decisionStatus: AutomationDecisionStatusEnum.SKIPPED_COOLDOWN,
            recursionDepth,
            durationMs: Date.now() - startedAt,
            inputSnapshot: params.rawSnapshot,
          });
          continue;
        }
      }

      if (!conversation) continue;

      const actionResults = await this.tagWorkflowExecutor.executeActionList({
        shopId: params.shopId,
        conversation,
        actions: rule.actionsJson || [],
        sourceLabel: rule.name,
        sourceSlug: `RULE:${rule.code}`,
        trigger: 'CUSTOM_EVENT',
        actorUserId: params.actorUserId || 'SYSTEM_AUTOMATION',
        recursionDepth: recursionDepth + 1,
        orderId: params.orderId || null,
        correlationId,
      });

      const hasFailed = actionResults.some((a) => a.status === 'FAILED');
      const decisionStatus = hasFailed
        ? AutomationDecisionStatusEnum.PARTIAL_FAILED
        : AutomationDecisionStatusEnum.EXECUTED;

      await Promise.all([
        this.ruleRepo.update(
          { id: rule.id, shopId: params.shopId },
          {
            executionCount: Number(rule.executionCount || 0) + 1,
            lastExecutedAt: new Date(),
          },
        ),
        this.recordTrace({
          shopId: params.shopId,
          correlationId,
          triggerTopic: params.triggerTopic,
          sourceType: AutomationTraceSourceTypeEnum.RULE,
          sourceId: rule.id,
          sourceName: rule.name,
          conversationId: conversation.id,
          orderId: params.orderId || null,
          customerId: conversation.customerId,
          decisionStatus,
          recursionDepth,
          durationMs: Date.now() - startedAt,
          inputSnapshot: params.rawSnapshot,
          actionResults,
        }),
      ]);

      this.realtimeEmitter.emitToConversation(
        SOCKET_CONFIG.namespaces.CHAT,
        conversation.id,
        SOCKET_CONFIG.events.AUTOMATION.RULE_EXECUTED,
        {
          shopId: params.shopId,
          ruleId: rule.id,
          ruleName: rule.name,
          correlationId,
          decisionStatus,
          conversationId: conversation.id,
        },
      );
    }
  }

  private resolveRuleTargetEngine(rule: AutomationRuleEntity): 'RULE' | 'BOT' | 'AI' {
    if (rule.domainGroup === AutomationDomainGroupEnum.BOT_FLOW) return 'BOT';
    if (rule.domainGroup === AutomationDomainGroupEnum.AI_AGENT) return 'AI';
    const actions = rule.actionsJson || [];
    if (
      actions.some(
        (a) => a.actionType === 'TRIGGER_BOT_FLOW' || a.actionType === 'ENROLL_BOT_SEQUENCE',
      )
    ) {
      return 'BOT';
    }
    if (
      actions.some(
        (a) => a.actionType === 'DISPATCH_AI_AGENT_TASK' || a.actionType === 'SET_AI_AGENT_MODE',
      )
    ) {
      return 'AI';
    }
    return 'RULE';
  }

  private matchesTriggerFilter(
    filter: AutomationRuleTriggerFilter | null | undefined,
    actual: {
      channelId?: string | null;
      interactionType?: string | null;
      triggerTagId?: string;
      activeTagIds?: string[];
      messageText?: string;
      fromOrderStatus?: PosOrderStatusEnum;
      toOrderStatus?: PosOrderStatusEnum;
      orderTotalAmount?: number;
      customerTier?: string | null;
      hasPhoneCollected?: boolean;
    },
  ): boolean {
    if (!filter) return true;

    if (
      Array.isArray(filter.channelIds) &&
      filter.channelIds.length > 0 &&
      (!actual.channelId || !filter.channelIds.includes(actual.channelId))
    ) {
      return false;
    }

    if (
      Array.isArray(filter.interactionTypes) &&
      filter.interactionTypes.length > 0 &&
      (!actual.interactionType ||
        !filter.interactionTypes.includes(
          actual.interactionType as 'INBOX' | 'COMMENT' | 'LIVESTREAM' | 'MARKETPLACE',
        ))
    ) {
      return false;
    }

    if (Array.isArray(filter.tagIds) && filter.tagIds.length > 0) {
      const candidateTags = new Set(actual.activeTagIds || []);
      if (actual.triggerTagId) candidateTags.add(actual.triggerTagId);
      if (!filter.tagIds.some((id) => candidateTags.has(id))) {
        return false;
      }
    }

    if (
      Array.isArray(filter.fromOrderStatuses) &&
      filter.fromOrderStatuses.length > 0 &&
      (!actual.fromOrderStatus || !filter.fromOrderStatuses.includes(actual.fromOrderStatus))
    ) {
      return false;
    }

    if (
      Array.isArray(filter.toOrderStatuses) &&
      filter.toOrderStatuses.length > 0 &&
      (!actual.toOrderStatus || !filter.toOrderStatuses.includes(actual.toOrderStatus))
    ) {
      return false;
    }

    if (Array.isArray(filter.keywords) && filter.keywords.length > 0) {
      const normalizedMsg = this.signalExtractor.normalizeVietnameseAccentFree(
        actual.messageText || '',
      );
      const matchedKw = filter.keywords.some((kw) =>
        normalizedMsg.includes(this.signalExtractor.normalizeVietnameseAccentFree(kw)),
      );
      if (!matchedKw) return false;
    }

    if (
      typeof filter.minOrderAmount === 'number' &&
      Number(actual.orderTotalAmount || 0) < filter.minOrderAmount
    ) {
      return false;
    }

    if (
      Array.isArray(filter.customerTiers) &&
      filter.customerTiers.length > 0 &&
      (!actual.customerTier || !filter.customerTiers.includes(actual.customerTier))
    ) {
      return false;
    }

    if (filter.onlyWhenCustomerHasPhone && !actual.hasPhoneCollected) {
      return false;
    }

    return true;
  }

  private async recordTrace(params: {
    shopId: string;
    correlationId: string;
    triggerTopic: string;
    sourceType: AutomationTraceSourceTypeEnum;
    sourceId: string;
    sourceName: string;
    conversationId?: string | null;
    orderId?: string | null;
    customerId?: string | null;
    decisionStatus: AutomationDecisionStatusEnum;
    recursionDepth: number;
    durationMs: number;
    inputSnapshot?: Record<string, unknown> | null;
    actionResults?: AutomationTraceActionResultItem[] | null;
    errorMessage?: string | null;
  }): Promise<void> {
    try {
      const trace = this.traceRepo.create({
        id: crypto.randomUUID(),
        createdAt: new Date(),
        shopId: params.shopId,
        correlationId: params.correlationId,
        triggerTopic: params.triggerTopic,
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        sourceName: params.sourceName.slice(0, 200),
        conversationId: params.conversationId || null,
        orderId: params.orderId || null,
        customerId: params.customerId || null,
        decisionStatus: params.decisionStatus,
        recursionDepth: params.recursionDepth,
        durationMs: Math.max(0, Math.round(params.durationMs)),
        inputSnapshotJson: this.arbitrationService.sanitizeSnapshotForTrace(params.inputSnapshot),
        actionResultsJson: params.actionResults || null,
        errorMessage: params.errorMessage || null,
      });
      await this.traceRepo.save(trace);
    } catch (err) {
      this.logger.warn(`Failed persisting AutomationExecutionTrace: ${String(err)}`);
    }
  }
}
