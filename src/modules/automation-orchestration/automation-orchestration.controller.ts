import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { Request } from 'express';
import { AutomationDomainGroupEnum, SavedFilterTargetScopeEnum } from 'src/common/enum';
import { PermissionCodeEnum } from 'src/common/enum/permission.enum';
import {
  CreateAutomationRuleDto,
  CreateSavedFilterViewDto,
  DryRunAutomationRuleDto,
  PreviewSavedFilterViewDto,
  PromoteFilterViewToRuleDto,
  QueryAutomationTracesDto,
  UpdateAutomationGovernanceConfigDto,
  UpdateAutomationRuleDto,
  UpdateSavedFilterViewDto,
} from 'src/dto/automation-orchestration/automation-orchestration.dto';
import { DBaseRes } from 'src/dto/base-res.dto';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import {
  RequireShopPermissions,
  ShopPermissionGuard,
} from 'src/modules/iam/guards/shop-permission.guard';
import { FieldLevelSecurityInterceptor } from 'src/modules/iam/interceptors/field-level-security.interceptor';

import { AutomationArbitrationService } from './services/automation-arbitration.service';
import { AutomationRuleEngineService } from './services/automation-rule-engine.service';

type AuthedReq = Request & { user: { id: string } };

@ApiTags('Automation Orchestration, Tag-Bot-AI Governance & Content Filter Views')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, ShopPermissionGuard)
@UseInterceptors(FieldLevelSecurityInterceptor)
@Controller('automation-orchestration')
export class AutomationOrchestrationController {
  constructor(
    private readonly ruleEngineService: AutomationRuleEngineService,
    private readonly arbitrationService: AutomationArbitrationService,
  ) {}

  @Get(':shopId/overview')
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Tổng quan trung tâm điều phối tự động hóa 24h & cấu hình phân xử' })
  async getOverview(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.ruleEngineService.getAutomationOverview(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched automation orchestration overview successfully',
      data,
    };
  }

  @Get(':shopId/rules')
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Danh sách luật điều phối tự động hóa đa phân hệ' })
  async listRules(
    @Param('shopId') shopId: string,
    @Query('domainGroup') domainGroup?: AutomationDomainGroupEnum,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.listRules(shopId, domainGroup);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched automation rules successfully',
      data,
    };
  }

  @Post(':shopId/rules')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Tạo luật điều phối tự động hóa mới (có kiểm tra tĩnh chống vòng lặp)' })
  async createRule(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: CreateAutomationRuleDto,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.createRule(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Created automation rule successfully',
      data,
    };
  }

  @Patch(':shopId/rules/:ruleId')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Cập nhật luật điều phối tự động hóa' })
  async updateRule(
    @Param('shopId') shopId: string,
    @Param('ruleId') ruleId: string,
    @Req() req: AuthedReq,
    @Body() dto: UpdateAutomationRuleDto,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.updateRule(shopId, ruleId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Updated automation rule successfully',
      data,
    };
  }

  @Delete(':shopId/rules/:ruleId')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Xóa luật điều phối tự động hóa' })
  async deleteRule(
    @Param('shopId') shopId: string,
    @Param('ruleId') ruleId: string,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.deleteRule(shopId, ruleId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Deleted automation rule successfully',
      data,
    };
  }

  @Post(':shopId/rules/:ruleId/dry-run')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Chạy giả lập (Dry-Run) một luật tự động hóa không ghi tác dụng phụ' })
  async dryRunRule(
    @Param('shopId') shopId: string,
    @Param('ruleId') ruleId: string,
    @Body() dto: DryRunAutomationRuleDto,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.dryRunRule(shopId, ruleId, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Simulated automation rule dry-run successfully',
      data,
    };
  }

  @Get(':shopId/governance')
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({
    summary: 'Lấy cấu hình phân xử Human-Override, Tag-Gate và ma trận trạng thái đơn',
  })
  async getGovernanceConfig(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.arbitrationService.getGovernanceConfig(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched automation governance config successfully',
      data,
    };
  }

  @Put(':shopId/governance')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Cập nhật cấu hình phân xử tự động hóa của cửa hàng' })
  async updateGovernanceConfig(
    @Param('shopId') shopId: string,
    @Body() dto: UpdateAutomationGovernanceConfigDto,
  ): Promise<DBaseRes> {
    const data = await this.arbitrationService.updateGovernanceConfig(shopId, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Updated automation governance config successfully',
      data,
    };
  }

  @Get(':shopId/order-status-tag-map')
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Lấy ma trận ánh xạ 14 trạng thái đơn POS/OMS <-> Tag & Botcake' })
  async getOrderStatusTagMap(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.ruleEngineService.getOrderStatusTagMap(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched order status to tag mapping successfully',
      data,
    };
  }

  @Get(':shopId/conversations/:conversationId/human-override')
  @RequireShopPermissions(PermissionCodeEnum.INBOX_CONVERSATION_VIEW)
  @ApiOperation({ summary: 'Kiểm tra trạng thái cửa sổ Human-Override Cooldown của hội thoại' })
  async getHumanOverrideState(
    @Param('shopId') shopId: string,
    @Param('conversationId') conversationId: string,
  ): Promise<DBaseRes> {
    const data = await this.arbitrationService.getHumanOverrideState(shopId, conversationId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched human override state successfully',
      data,
    };
  }

  @Post(':shopId/conversations/:conversationId/release-human-override')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.INBOX_CONVERSATION_VIEW)
  @ApiOperation({ summary: 'Nhân viên chủ động trả quyền lại cho Bot/AI Agent ngay lập tức' })
  async releaseHumanOverride(
    @Param('shopId') shopId: string,
    @Param('conversationId') conversationId: string,
    @Req() req: AuthedReq,
  ): Promise<DBaseRes> {
    const data = await this.arbitrationService.releaseHumanOverride(
      shopId,
      conversationId,
      req.user.id,
    );
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Released human override lock successfully',
      data,
    };
  }

  @Get(':shopId/traces')
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Tra cứu nhật ký nhân quả thực thi tự động hóa (bảng phân vùng tháng)' })
  async listExecutionTraces(
    @Param('shopId') shopId: string,
    @Query() query: QueryAutomationTracesDto,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.listExecutionTraces(shopId, query);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched automation execution traces successfully',
      data,
    };
  }

  @Post(':shopId/traces/:traceId/replay')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Chạy lại (Replay) một bản ghi thực thi tự động hóa đã lưu' })
  async replayExecutionTrace(
    @Param('shopId') shopId: string,
    @Param('traceId') traceId: string,
    @Req() req: AuthedReq,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.replayExecutionTrace(shopId, traceId, req.user.id);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Replayed automation execution trace successfully',
      data,
    };
  }

  @Get(':shopId/filter-views')
  @RequireShopPermissions(PermissionCodeEnum.INBOX_CONVERSATION_VIEW)
  @ApiOperation({ summary: 'Danh sách bộ lọc nội dung & hội thoại đã lưu (F15.9)' })
  async listSavedFilterViews(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Query('targetScope') targetScope?: SavedFilterTargetScopeEnum,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.listSavedFilterViews(
      shopId,
      req.user.id,
      targetScope,
    );
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched saved filter views successfully',
      data,
    };
  }

  @Post(':shopId/filter-views')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.INBOX_CONVERSATION_VIEW)
  @ApiOperation({ summary: 'Tạo bộ lọc nội dung tùy chỉnh mới (F15.9)' })
  async createSavedFilterView(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: CreateSavedFilterViewDto,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.createSavedFilterView(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Created saved filter view successfully',
      data,
    };
  }

  @Patch(':shopId/filter-views/:viewId')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.INBOX_CONVERSATION_VIEW)
  @ApiOperation({ summary: 'Cập nhật bộ lọc nội dung đã lưu (F15.9)' })
  async updateSavedFilterView(
    @Param('shopId') shopId: string,
    @Param('viewId') viewId: string,
    @Req() req: AuthedReq,
    @Body() dto: UpdateSavedFilterViewDto,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.updateSavedFilterView(
      shopId,
      viewId,
      req.user.id,
      dto,
    );
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Updated saved filter view successfully',
      data,
    };
  }

  @Delete(':shopId/filter-views/:viewId')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.INBOX_CONVERSATION_VIEW)
  @ApiOperation({ summary: 'Xóa bộ lọc nội dung đã lưu (F15.9)' })
  async deleteSavedFilterView(
    @Param('shopId') shopId: string,
    @Param('viewId') viewId: string,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.deleteSavedFilterView(shopId, viewId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Deleted saved filter view successfully',
      data,
    };
  }

  @Post(':shopId/filter-views/preview')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.INBOX_CONVERSATION_VIEW)
  @ApiOperation({ summary: 'Xem trước số lượng bản ghi khớp với AST bộ lọc nội dung (F15.9)' })
  async previewFilterViewCount(
    @Param('shopId') shopId: string,
    @Body() dto: PreviewSavedFilterViewDto,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.previewFilterViewCount(shopId, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Previewed saved filter view count successfully',
      data,
    };
  }

  @Post(':shopId/filter-views/:viewId/promote-to-rule')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.TAG_AUTO_RULE_CONFIGURE)
  @ApiOperation({ summary: 'Chuyển đổi bộ lọc nội dung đã lưu thành luật tự động hóa (F15.9)' })
  async promoteFilterViewToRule(
    @Param('shopId') shopId: string,
    @Param('viewId') viewId: string,
    @Req() req: AuthedReq,
    @Body() dto: PromoteFilterViewToRuleDto,
  ): Promise<DBaseRes> {
    const data = await this.ruleEngineService.promoteFilterViewToRule(
      shopId,
      viewId,
      req.user.id,
      dto,
    );
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Promoted saved filter view to automation rule successfully',
      data,
    };
  }
}
