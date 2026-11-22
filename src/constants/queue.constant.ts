export const QUEUE_NAME = {
  MAIL: 'mail_queue',
  WEBHOOK_INBOUND_HIGH_PRIORITY: 'webhook_inbound_high_priority_queue',
  BOT_FLOW_EXECUTION: 'bot_flow_execution_queue',
  BOT_SEQUENCE_24H: 'bot_sequence_24h_queue',
  BOT_BROADCAST_DISPATCH: 'bot_broadcast_dispatch_queue',
  AD_SPEND_SYNC: 'ad_spend_sync_queue',
} as const;

export const JOB_NAME = {
  SEND_WELCOME: 'send_welcome',
  SEND_FORGOT_PASSWORD: 'send_reset_otp',
  HIDE_PHONE_COMMENT_FAST: 'hide_phone_comment_fast',
  EXECUTE_BOT_FLOW_DELAYED_NODE: 'execute_bot_flow_delayed_node',
  EXECUTE_BOT_SEQUENCE_STEP: 'execute_bot_sequence_step',
  DISPATCH_BROADCAST_BATCH: 'dispatch_broadcast_batch',
  SYNC_DAILY_AD_SPEND: 'sync_daily_ad_spend',
} as const;
