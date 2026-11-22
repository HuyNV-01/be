import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { Request } from 'express';
import { BotSequenceSubscriptionStatusEnum } from 'src/common/enum/bot-automation.enum';
import { PermissionCodeEnum } from 'src/common/enum/permission.enum';
import { DBaseRes } from 'src/dto/base-res.dto';
import {
  CreateBroadcastCampaignDto,
  DispatchTransactionalFallbackDto,
  EnrollSequence24hDto,
  SimulateBotFlowRunDto,
  UpsertBotFlowGraphDto,
} from 'src/dto/bot-automation/bot-automation.dto';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import {
  RequireShopPermissions,
  ShopPermissionGuard,
} from 'src/modules/iam/guards/shop-permission.guard';
import { FieldLevelSecurityInterceptor } from 'src/modules/iam/interceptors/field-level-security.interceptor';

import { BotDagExecutorService } from './services/bot-dag-executor.service';
import { BotSequence24hService } from './services/bot-sequence-24h.service';
import { SafeBroadcastCampaignService } from './services/safe-broadcast-campaign.service';
import { ZaloZnsFallbackService } from './services/zalo-zns-fallback.service';

type AuthedReq = Request & { user: { id: string } };

@ApiTags('M13 Botcake DAG Flow, 24h Smart Sequence, Zalo ZNS Fallback & Broadcast (T11)')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, ShopPermissionGuard)
@UseInterceptors(FieldLevelSecurityInterceptor)
@Controller('bot-automation')
export class BotAutomationController {
  constructor(
    private readonly dagService: BotDagExecutorService,
    private readonly sequenceService: BotSequence24hService,
    private readonly znsFallbackService: ZaloZnsFallbackService,
    private readonly broadcastService: SafeBroadcastCampaignService,
  ) {}

  @Get(':shopId/flows')
  @RequireShopPermissions(PermissionCodeEnum.BOT_FLOW_BUILDER_MANAGE)
  @ApiOperation({ summary: 'F13.1: Danh sách kịch bản Botcake Visual DAG Flow' })
  async listFlows(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.dagService.listFlows(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched Botcake DAG flows successfully',
      data,
    };
  }

  @Post(':shopId/flows')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.BOT_FLOW_BUILDER_MANAGE)
  @ApiOperation({ summary: 'F13.1: Lưu hoặc cập nhật đồ thị kịch bản Botcake DAG Flow' })
  async upsertFlow(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: UpsertBotFlowGraphDto,
  ): Promise<DBaseRes> {
    const data = await this.dagService.upsertFlow(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Upserted Botcake DAG flow successfully',
      data,
    };
  }

  @Post(':shopId/flows/:flowId/simulate')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.BOT_FLOW_BUILDER_MANAGE)
  @ApiOperation({
    summary: 'F13.1: Chạy thử kịch bản DAG Flow trên 1 hội thoại và ghi log phân vùng',
  })
  async simulateFlow(
    @Param('shopId') shopId: string,
    @Param('flowId') flowId: string,
    @Body() dto: SimulateBotFlowRunDto,
  ): Promise<DBaseRes> {
    const data = await this.dagService.executeFlowFromNode({
      shopId,
      flowId,
      conversationId: dto.conversationId,
      inboundText: dto.inboundText,
      commentId: dto.commentId,
    });
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Simulated Botcake DAG flow execution successfully',
      data,
    };
  }

  @Get(':shopId/flows/:flowId/logs')
  @RequireShopPermissions(PermissionCodeEnum.BOT_FLOW_BUILDER_MANAGE)
  @ApiOperation({
    summary: 'F13.1: Nhật ký thực thi từng Node của kịch bản (bảng phân vùng tháng)',
  })
  async listFlowLogs(
    @Param('shopId') shopId: string,
    @Param('flowId') flowId: string,
  ): Promise<DBaseRes> {
    const data = await this.dagService.listExecutionLogs(shopId, flowId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched Botcake flow execution logs successfully',
      data,
    };
  }

  @Get(':shopId/sequences/subscriptions')
  @RequireShopPermissions(PermissionCodeEnum.BOT_SEQUENCE_24H_MANAGE)
  @ApiOperation({
    summary: 'F13.2: Danh sách phiên bám đuổi 24h & trạng thái Smart Goal Cancellation',
  })
  async listSubscriptions(
    @Param('shopId') shopId: string,
    @Query('status') status?: BotSequenceSubscriptionStatusEnum,
  ): Promise<DBaseRes> {
    const data = await this.sequenceService.listSubscriptions(shopId, status);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched 24h sequence subscriptions successfully',
      data,
    };
  }

  @Post(':shopId/sequences/enroll')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.BOT_SEQUENCE_24H_MANAGE)
  @ApiOperation({ summary: 'F13.2: Đăng ký hội thoại vào chuỗi bám đuổi 24h' })
  async enrollSequence(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: EnrollSequence24hDto,
  ): Promise<DBaseRes> {
    const data = await this.sequenceService.enrollConversation(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Enrolled conversation into 24h sequence successfully',
      data,
    };
  }

  @Post(':shopId/sequences/subscriptions/:subscriptionId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.BOT_SEQUENCE_24H_MANAGE)
  @ApiOperation({ summary: 'F13.2: Hủy thủ công 1 phiên bám đuổi 24h đang chạy' })
  async cancelSubscription(
    @Param('shopId') shopId: string,
    @Param('subscriptionId') subscriptionId: string,
  ): Promise<DBaseRes> {
    const data = await this.sequenceService.cancelById(shopId, subscriptionId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Cancelled 24h sequence subscription successfully',
      data,
    };
  }

  @Post(':shopId/zns-fallback/dispatch')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.BOT_SEQUENCE_24H_MANAGE)
  @ApiOperation({
    summary: 'F13.3: Gửi tin giao dịch có tự động chuyển kênh Zalo ZNS khi quá 24h Meta',
  })
  async dispatchWithZnsFallback(
    @Param('shopId') shopId: string,
    @Body() dto: DispatchTransactionalFallbackDto,
  ): Promise<DBaseRes> {
    const data = await this.znsFallbackService.dispatchWith24hZaloZnsFallback({
      shopId,
      conversationId: dto.conversationId,
      messageText: dto.messageText,
      zaloZnsTemplateId: dto.zaloZnsTemplateId,
      znsTemplateData: dto.znsTemplateData,
    });
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Dispatched transactional message with Zalo ZNS fallback successfully',
      data,
    };
  }

  @Get(':shopId/broadcasts')
  @RequireShopPermissions(PermissionCodeEnum.BOT_BROADCAST_EXECUTE)
  @ApiOperation({ summary: 'F13.4: Danh sách chiến dịch Broadcast có điều tốc & Circuit Breaker' })
  async listBroadcasts(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.broadcastService.listCampaigns(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched broadcast campaigns successfully',
      data,
    };
  }

  @Post(':shopId/broadcasts')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.BOT_BROADCAST_EXECUTE)
  @ApiOperation({ summary: 'F13.4: Tạo chiến dịch Broadcast mới (bắt buộc Spintax)' })
  async createBroadcast(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: CreateBroadcastCampaignDto,
  ): Promise<DBaseRes> {
    const data = await this.broadcastService.createCampaign(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Created safe broadcast campaign successfully',
      data,
    };
  }

  @Post(':shopId/broadcasts/:campaignId/launch')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.BOT_BROADCAST_EXECUTE)
  @ApiOperation({ summary: 'F13.4: Kích hoạt chạy chiến dịch Broadcast với bộ điều tốc Redis' })
  async launchBroadcast(
    @Param('shopId') shopId: string,
    @Param('campaignId') campaignId: string,
  ): Promise<DBaseRes> {
    const data = await this.broadcastService.launchCampaign(shopId, campaignId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Launched broadcast campaign successfully',
      data,
    };
  }

  @Post(':shopId/broadcasts/:campaignId/pause')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.BOT_BROADCAST_EXECUTE)
  @ApiOperation({ summary: 'F13.4: Tạm dừng khẩn cấp chiến dịch Broadcast' })
  async pauseBroadcast(
    @Param('shopId') shopId: string,
    @Param('campaignId') campaignId: string,
  ): Promise<DBaseRes> {
    const data = await this.broadcastService.pauseCampaign(shopId, campaignId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Paused broadcast campaign successfully',
      data,
    };
  }
}
