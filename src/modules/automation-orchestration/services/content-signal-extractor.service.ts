import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';

import {
  ContentFilterOperatorEnum,
  ContentSentimentBandEnum,
  DomainEventTopicEnum,
} from 'src/common/enum';
import {
  AutomationConditionGroup,
  AutomationConditionLeaf,
} from 'src/entity/automation-rule.entity';
import { ConversationContentSignals, ConversationEntity } from 'src/entity/conversation.entity';
import { ContentMatcherRuleConfig } from 'src/entity/saved-filter-view.entity';
import { Repository } from 'typeorm';

export interface ContentEvaluationContext {
  messageText?: string;
  normalizedText?: string;
  channelId?: string | null;
  channelType?: string | null;
  interactionType?: string | null;
  activeTagIds?: string[];
  hasPhoneCollected?: boolean;
  hasOrderCreated?: boolean;
  supportStatus?: string | null;
  aiHandlingMode?: string | null;
  orderStatus?: string | null;
  orderTotalAmount?: number | null;
  customerTier?: string | null;
  contentSignals?: ConversationContentSignals | null;
}

const VN_PHONE_DETECT_REGEX = /(?:\+84|84|0)(?:3|5|7|8|9)[0-9.\-\s]{8,10}\b/;
const VN_PHONE_REDACT_REGEX = /(?:\+84|84|0)(?:3|5|7|8|9)[0-9.\-\s]{8,10}\b/g;
const EXTERNAL_URL_REGEX =
  /https?:\/\/[^\s]+|(?:www\.|shopee\.vn|tiktok\.com|lazada\.vn|zalo\.me)/i;
const SKU_MENTION_REGEX = /\b[A-Z]{2,5}[-_]?[0-9]{2,6}\b/g;

// Chặn các biểu thức có lượng từ lồng nhau (nested quantifiers) hoặc backreference gây ReDoS CPU spike
const UNSAFE_REGEX_PATTERN = /(\([^)]*[+*?][^)]*\)[+*?]|\(\?<=|\(\?<!|\\[1-9]|\[[^\]]*\][+*]{2,})/;

const INTENT_LEXICON: Record<string, string[]> = {
  PRICE_INQUIRY: ['bao nhieu', 'gia sao', 'xin gia', 'bao gia', 'gia bn', 'may tien', 'ib gia'],
  WHOLESALE_INQUIRY: ['lay si', 'gia si', 'mua si', 'ctv', 'cong tac vien', 'dai ly', 'nhap si'],
  COMPLAINT_REFUND: [
    'khieu nai',
    'hoan tien',
    'doi tra',
    'hang loi',
    'rach',
    'vo',
    'lua dao',
    'sai mau',
    'thieu hang',
  ],
  SHIPPING_TRACKING: ['ship chua', 'bao lau nhan', 'ma van don', 'giao chua', 'khi nao toi'],
  ORDER_CONFIRM: ['chot don', 'lay 1', 'dat hang', 'len don', 'ship cho', 'gui ve'],
  BANK_TRANSFER_PROOF: ['da ck', 'da chuyen khoan', 'chuyen khoan roi', 'bill ck', 'bank roi'],
  STOCK_CHECK: ['con hang', 'con size', 'het hang', 'con mau', 'co san'],
};

const ADDRESS_KEYWORDS = [
  'phuong ',
  'quan ',
  'huyen ',
  'xa ',
  'tinh ',
  'thanh pho',
  'tp ',
  'ngo ',
  'hem ',
  'duong ',
  'chung cu',
  'so nha',
];

const URGENT_ANGER_KEYWORDS = [
  'lua dao',
  'phot',
  'boc phot',
  'treo dau de',
  'qua te',
  'lam an kieu gi',
  'hoan tien ngay',
];

const NEGATIVE_KEYWORDS = [
  'cham qua',
  'lau qua',
  'khong hai long',
  'hang loi',
  'sai hang',
  'thieu hang',
  'buon',
  'that vong',
];

const POSITIVE_KEYWORDS = [
  'dep qua',
  'ung qua',
  'cam on',
  'tuyet voi',
  'nhiet tinh',
  'giao nhanh',
  'rat thich',
];

@Injectable()
export class ContentSignalExtractorService {
  private readonly logger = new Logger(ContentSignalExtractorService.name);

  constructor(
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
  ) {}

  public normalizeVietnameseAccentFree(raw: string): string {
    if (!raw) return '';
    return raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  public validateSafeRegex(pattern: string): { isValid: boolean; reason?: string } {
    if (!pattern || !pattern.trim()) {
      return { isValid: false, reason: 'Biểu thức Regex không được để trống' };
    }
    if (pattern.length > 120) {
      return { isValid: false, reason: 'Biểu thức Regex tối đa 120 ký tự để chống ReDoS' };
    }
    if (UNSAFE_REGEX_PATTERN.test(pattern)) {
      return {
        isValid: false,
        reason: 'Biểu thức Regex chứa cấu trúc lồng nhau không an toàn (nguy cơ ReDoS)',
      };
    }
    try {
      new RegExp(pattern, 'i');
      return { isValid: true };
    } catch {
      return { isValid: false, reason: 'Cú pháp Regex không hợp lệ' };
    }
  }

  public extractSignalsFromText(
    rawText: string,
    hasImageAttachment = false,
  ): ConversationContentSignals {
    const safeRaw = rawText || '';
    const hasPhonePattern = VN_PHONE_DETECT_REGEX.test(safeRaw);
    const redactedText = safeRaw.replace(VN_PHONE_REDACT_REGEX, '[PHONE]');
    const normalized = this.normalizeVietnameseAccentFree(redactedText);

    const detectedIntents: string[] = [];
    for (const [intentCode, phrases] of Object.entries(INTENT_LEXICON)) {
      if (phrases.some((phrase) => normalized.includes(phrase))) {
        detectedIntents.push(intentCode);
      }
    }

    let sentimentBand = ContentSentimentBandEnum.NEUTRAL;
    if (URGENT_ANGER_KEYWORDS.some((kw) => normalized.includes(kw))) {
      sentimentBand = ContentSentimentBandEnum.URGENT_ANGER;
    } else if (NEGATIVE_KEYWORDS.some((kw) => normalized.includes(kw))) {
      sentimentBand = ContentSentimentBandEnum.NEGATIVE;
    } else if (POSITIVE_KEYWORDS.some((kw) => normalized.includes(kw))) {
      sentimentBand = ContentSentimentBandEnum.POSITIVE;
    }

    const hasAddressPattern = ADDRESS_KEYWORDS.some((kw) => normalized.includes(kw));
    const hasExternalLink = EXTERNAL_URL_REGEX.test(safeRaw);
    const skuMatches = safeRaw.toUpperCase().match(SKU_MENTION_REGEX) || [];
    const mentionedSkuCodes = Array.from(new Set(skuMatches)).slice(0, 10);

    return {
      lastNormalizedText: normalized.slice(0, 500),
      detectedIntents,
      sentimentBand,
      hasPhonePattern,
      hasAddressPattern,
      hasExternalLink,
      hasImageAttachment,
      mentionedSkuCodes,
      lastMessageCharLength: safeRaw.trim().length,
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * Trích xuất tín hiệu nội dung chuẩn hóa theo thời gian thực khi khách nhắn tin mới.
   * Bỏ qua các bản ghi đồng bộ lịch sử (isHistoricalBackfill) để không ghi đè tín hiệu mới nhất.
   */
  @OnEvent(DomainEventTopicEnum.CHAT_MESSAGE_INBOUND, { async: true })
  public async handleInboundMessageSignalExtraction(payload: {
    shopId: string;
    conversationId: string;
    content?: string;
    messageType?: string;
    isHistoricalBackfill?: boolean;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || payload.isHistoricalBackfill) {
      return;
    }

    try {
      const hasImageAttachment = payload.messageType === 'IMAGE';
      const signals = this.extractSignalsFromText(payload.content || '', hasImageAttachment);
      await this.conversationRepo.update(
        { id: payload.conversationId, shopId: payload.shopId },
        { contentSignalsJson: signals },
      );
    } catch (err) {
      this.logger.warn(
        `Failed extracting content signals for conv ${payload.conversationId}: ${String(err)}`,
      );
    }
  }

  public evaluateConditionGroup(
    group: AutomationConditionGroup | null | undefined,
    context: ContentEvaluationContext,
    depth = 0,
  ): boolean {
    if (!group || depth > 2) {
      return true;
    }

    const leafResults = (group.conditions || []).map((leaf) =>
      this.evaluateLeafCondition(leaf, context),
    );
    const childGroupResults = (group.groups || []).map((child) =>
      this.evaluateConditionGroup(child, context, depth + 1),
    );

    const allResults = [...leafResults, ...childGroupResults];
    if (allResults.length === 0) {
      return true;
    }

    const combined = group.logic === 'OR' ? allResults.some(Boolean) : allResults.every(Boolean);

    return group.negate ? !combined : combined;
  }

  public matchesContentMatcherConfig(
    config: ContentMatcherRuleConfig | null | undefined,
    context: ContentEvaluationContext,
  ): boolean {
    if (!config) return true;

    const rawText = context.messageText || context.contentSignals?.lastNormalizedText || '';
    const useAccentInsensitive = config.accentInsensitive !== false;
    const targetText = useAccentInsensitive
      ? this.normalizeVietnameseAccentFree(rawText)
      : rawText.toLowerCase();

    if (Array.isArray(config.keywords) && config.keywords.length > 0) {
      const normalizedKeywords = config.keywords
        .map((kw) =>
          useAccentInsensitive ? this.normalizeVietnameseAccentFree(kw) : kw.toLowerCase(),
        )
        .filter(Boolean);

      if (normalizedKeywords.length > 0) {
        const mode = config.matchMode || 'CONTAINS_ANY';
        if (mode === 'CONTAINS_ALL') {
          if (!normalizedKeywords.every((kw) => targetText.includes(kw))) return false;
        } else if (mode === 'EXACT_PHRASE') {
          if (
            !normalizedKeywords.some((kw) => targetText === kw || targetText.includes(` ${kw} `))
          ) {
            return false;
          }
        } else {
          if (!normalizedKeywords.some((kw) => targetText.includes(kw))) return false;
        }
      }
    }

    if (Array.isArray(config.excludeKeywords) && config.excludeKeywords.length > 0) {
      const excluded = config.excludeKeywords
        .map((kw) =>
          useAccentInsensitive ? this.normalizeVietnameseAccentFree(kw) : kw.toLowerCase(),
        )
        .filter(Boolean);
      if (excluded.some((kw) => targetText.includes(kw))) {
        return false;
      }
    }

    if (config.safeRegexPattern) {
      const check = this.validateSafeRegex(config.safeRegexPattern);
      if (!check.isValid) return false;
      const regex = new RegExp(config.safeRegexPattern, 'i');
      if (!regex.test(rawText) && !regex.test(targetText)) return false;
    }

    const signals = context.contentSignals || this.extractSignalsFromText(rawText);

    if (Array.isArray(config.requiredIntents) && config.requiredIntents.length > 0) {
      const hasIntent = config.requiredIntents.some((intent) =>
        signals.detectedIntents.includes(intent),
      );
      if (!hasIntent) return false;
    }

    if (Array.isArray(config.sentimentBands) && config.sentimentBands.length > 0) {
      if (!config.sentimentBands.includes(signals.sentimentBand)) return false;
    }

    if (config.requireImageAttachment && !signals.hasImageAttachment) return false;
    if (config.requireExternalLink && !signals.hasExternalLink) return false;
    if (config.requirePhonePattern && !signals.hasPhonePattern) return false;
    if (config.requireAddressPattern && !signals.hasAddressPattern) return false;
    if (config.requireSkuMention && signals.mentionedSkuCodes.length === 0) return false;

    if (
      typeof config.minMessageLength === 'number' &&
      signals.lastMessageCharLength < config.minMessageLength
    ) {
      return false;
    }

    if (
      typeof config.maxMessageLength === 'number' &&
      signals.lastMessageCharLength > config.maxMessageLength
    ) {
      return false;
    }

    return true;
  }

  private resolveFieldValue(field: string, context: ContentEvaluationContext): unknown {
    const signals = context.contentSignals;
    switch (field) {
      case 'message.text':
      case 'content.text':
        return context.messageText ?? signals?.lastNormalizedText ?? '';
      case 'content.intents':
        return signals?.detectedIntents ?? [];
      case 'content.sentimentBand':
        return signals?.sentimentBand ?? ContentSentimentBandEnum.NEUTRAL;
      case 'content.hasPhonePattern':
        return Boolean(signals?.hasPhonePattern || context.hasPhoneCollected);
      case 'content.hasAddressPattern':
        return Boolean(signals?.hasAddressPattern);
      case 'content.hasExternalLink':
        return Boolean(signals?.hasExternalLink);
      case 'content.hasImageAttachment':
        return Boolean(signals?.hasImageAttachment);
      case 'content.mentionedSkuCodes':
        return signals?.mentionedSkuCodes ?? [];
      case 'content.charLength':
        return signals?.lastMessageCharLength ?? (context.messageText?.length || 0);
      case 'conversation.channelId':
        return context.channelId ?? '';
      case 'conversation.channelType':
        return context.channelType ?? '';
      case 'conversation.interactionType':
        return context.interactionType ?? '';
      case 'conversation.activeTagIds':
        return context.activeTagIds ?? [];
      case 'conversation.hasPhoneCollected':
        return Boolean(context.hasPhoneCollected);
      case 'conversation.hasOrderCreated':
        return Boolean(context.hasOrderCreated);
      case 'conversation.supportStatus':
        return context.supportStatus ?? '';
      case 'conversation.aiHandlingMode':
        return context.aiHandlingMode ?? '';
      case 'order.status':
        return context.orderStatus ?? '';
      case 'order.totalAmount':
        return Number(context.orderTotalAmount ?? 0);
      case 'customer.tier':
        return context.customerTier ?? '';
      default:
        return undefined;
    }
  }

  private evaluateLeafCondition(
    leaf: AutomationConditionLeaf,
    context: ContentEvaluationContext,
  ): boolean {
    const actual = this.resolveFieldValue(leaf.field, context);
    const accentInsensitive = leaf.accentInsensitive !== false;

    const normalizeStr = (input: unknown): string => {
      const str = String(input ?? '');
      return accentInsensitive ? this.normalizeVietnameseAccentFree(str) : str.toLowerCase();
    };

    switch (leaf.operator) {
      case ContentFilterOperatorEnum.IS_TRUE:
        return Boolean(actual) === true;

      case ContentFilterOperatorEnum.IS_FALSE:
        return Boolean(actual) === false;

      case ContentFilterOperatorEnum.EQUALS:
        return normalizeStr(actual) === normalizeStr(leaf.value);

      case ContentFilterOperatorEnum.GTE:
        return Number(actual ?? 0) >= Number(leaf.value ?? 0);

      case ContentFilterOperatorEnum.LTE:
        return Number(actual ?? 0) <= Number(leaf.value ?? 0);

      case ContentFilterOperatorEnum.STARTS_WITH:
        return normalizeStr(actual).startsWith(normalizeStr(leaf.value));

      case ContentFilterOperatorEnum.EXACT_PHRASE:
        return normalizeStr(actual) === normalizeStr(leaf.value);

      case ContentFilterOperatorEnum.CONTAINS_ANY: {
        const haystack = normalizeStr(actual);
        const needles = Array.isArray(leaf.value) ? leaf.value : [String(leaf.value ?? '')];
        return needles
          .map(normalizeStr)
          .filter(Boolean)
          .some((n) => haystack.includes(n));
      }

      case ContentFilterOperatorEnum.CONTAINS_ALL: {
        const haystack = normalizeStr(actual);
        const needles = Array.isArray(leaf.value) ? leaf.value : [String(leaf.value ?? '')];
        const validNeedles = needles.map(normalizeStr).filter(Boolean);
        return validNeedles.length > 0 && validNeedles.every((n) => haystack.includes(n));
      }

      case ContentFilterOperatorEnum.NOT_CONTAINS: {
        const haystack = normalizeStr(actual);
        const needles = Array.isArray(leaf.value) ? leaf.value : [String(leaf.value ?? '')];
        return !needles
          .map(normalizeStr)
          .filter(Boolean)
          .some((n) => haystack.includes(n));
      }

      case ContentFilterOperatorEnum.REGEX_SAFE: {
        const pattern = String(leaf.value ?? '');
        if (!this.validateSafeRegex(pattern).isValid) return false;
        const regex = new RegExp(pattern, 'i');
        return regex.test(String(actual ?? '')) || regex.test(normalizeStr(actual));
      }

      case ContentFilterOperatorEnum.IN_ANY: {
        const expected = Array.isArray(leaf.value)
          ? leaf.value.map(String)
          : [String(leaf.value ?? '')];
        if (Array.isArray(actual)) {
          const actualSet = new Set(actual.map(String));
          return expected.some((item) => actualSet.has(item));
        }
        return expected.includes(String(actual ?? ''));
      }

      case ContentFilterOperatorEnum.IN_ALL: {
        const expected = Array.isArray(leaf.value)
          ? leaf.value.map(String)
          : [String(leaf.value ?? '')];
        if (!Array.isArray(actual) || expected.length === 0) return false;
        const actualSet = new Set(actual.map(String));
        return expected.every((item) => actualSet.has(item));
      }

      case ContentFilterOperatorEnum.NOT_IN: {
        const expected = Array.isArray(leaf.value)
          ? leaf.value.map(String)
          : [String(leaf.value ?? '')];
        if (Array.isArray(actual)) {
          const actualSet = new Set(actual.map(String));
          return !expected.some((item) => actualSet.has(item));
        }
        return !expected.includes(String(actual ?? ''));
      }

      default:
        return false;
    }
  }
}
