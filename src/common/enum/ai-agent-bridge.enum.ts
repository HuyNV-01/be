export enum AiAgentTransportTypeEnum {
  REVERSE_WS = 'REVERSE_WS',
  LOCAL_HTTP = 'LOCAL_HTTP',
  MCP = 'MCP',
}

export enum AiAgentConnectionStatusEnum {
  ONLINE = 'ONLINE',
  OFFLINE = 'OFFLINE',
  DEGRADED = 'DEGRADED',
  DISABLED = 'DISABLED',
}

export enum AiSandboxToolNameEnum {
  SEARCH_CATALOG_SKU = 'searchCatalogSku',
  CHECK_REALTIME_WAREHOUSE_STOCK = 'checkRealtimeWarehouseStock',
  RECOMMEND_SIZE_BY_HEIGHT_WEIGHT = 'recommendSizeByHeightWeight',
  LOOKUP_CUSTOMER_TRUST_SCORE = 'lookupCustomerTrustScore',
  CALCULATE_SHIPPING_FEE_QUOTE = 'calculateShippingFeeQuote',
  PREPARE_POS_DRAFT_CART = 'preparePosDraftCart',
  ASSIGN_CONVERSATION_TAG = 'assignConversationTag',
  LOOKUP_ORDER_TRACKING_STATUS = 'lookupOrderTrackingStatus',
}
