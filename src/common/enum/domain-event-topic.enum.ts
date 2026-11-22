export enum DomainEventTopicEnum {
  // 1. Hội thoại, Tin nhắn & NER
  CHAT_MESSAGE_INBOUND = 'chat.message.inbound',
  CHAT_MESSAGE_OUTBOUND_BY_HUMAN = 'chat.message.outbound_human',
  NER_PHONE_EXTRACTED = 'ner.phone.extracted',
  NER_ADDRESS_EXTRACTED = 'ner.address.extracted',

  // 2. Hệ thống Tag & Tag Workflow
  TAG_ASSIGNED = 'tag.assigned',
  TAG_REMOVED = 'tag.removed',
  TAG_WORKFLOW_SEND_QUICK_REPLY = 'tag.workflow.send_quick_reply',
  TAG_WORKFLOW_ADD_INTERNAL_NOTE = 'tag.workflow.add_internal_note',
  TAG_WORKFLOW_MUTATE_RELATED_TAGS = 'tag.workflow.mutate_related_tags',
  CUSTOM_TAG_EVENT_DISPATCHED = 'custom.tag_event.dispatched',

  // 3. Botcake Visual DAG & Sequence 24h
  BOT_COMMENT_ACTION_EXECUTE = 'bot.comment_action.execute',
  BOT_SEND_MESSAGE_EXECUTE = 'bot.send_message.execute',
  BOT_COLLECT_INPUT_PROMPT = 'bot.collect_input.prompt',
  BOT_POS_CART_ADD_ITEM = 'bot.pos_cart.add_item',
  BOT_HANDOFF_EXECUTE = 'bot.handoff.execute',

  // 4. Local AI Agent Bridge & Tool Sandbox
  AI_AUTOPILOT_SEND_REPLY = 'ai.autopilot.send_reply',
  AI_POS_DRAFT_CART_PREPARED = 'ai.pos_draft_cart.prepared',
  AI_HANDOFF_TO_HUMAN = 'ai.handoff.to_human',

  // 5. POS, VietQR, OMS 12 Bước & Tài chính
  POS_DRAFT_CREATED = 'pos.draft.created',
  POS_ORDER_CREATED = 'pos.order.created',
  POS_VIETQR_PAID = 'pos.vietqr.paid',
  OMS_ORDER_STATUS_CHANGED = 'oms.order.status_changed',
  CARRIER_DELIVERY_FAILED = 'carrier.delivery.failed',
  OMS_COD_BATCH_RECONCILED = 'oms.cod_batch.reconciled',
}

export interface AutomationExecutionContext {
  correlationId?: string;
  recursionDepth?: number;
  maxDepth?: number;
  visitedRuleIds?: string[];
  visitedTagIds?: string[];
  visitedFlowIds?: string[];
  isHistoricalBackfill?: boolean;
}
