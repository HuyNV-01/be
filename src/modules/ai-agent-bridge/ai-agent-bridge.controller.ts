import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { Request } from 'express';
import { PermissionCodeEnum } from 'src/common/enum/permission.enum';
import {
  ExecuteSandboxToolDto,
  RequestAiCopilotDraftDto,
  SubmitLocalAgentDraftCallbackDto,
  UpdateConversationAiModeDto,
  UpsertAiAgentConnectionDto,
  UpsertAiKnowledgeDocDto,
} from 'src/dto/ai-agent-bridge/ai-agent-bridge.dto';
import { DBaseRes } from 'src/dto/base-res.dto';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import {
  RequireShopPermissions,
  ShopPermissionGuard,
} from 'src/modules/iam/guards/shop-permission.guard';
import { FieldLevelSecurityInterceptor } from 'src/modules/iam/interceptors/field-level-security.interceptor';

import { AgentToolSandboxService } from './services/agent-tool-sandbox.service';
import { AiAgentBridgeService } from './services/ai-agent-bridge.service';

type AuthedReq = Request & { user: { id: string } };

@ApiTags('M08 Local AI Agent Bridge (/agent-bridge) & 8-Tool Sandbox')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, ShopPermissionGuard)
@UseInterceptors(FieldLevelSecurityInterceptor)
@Controller('ai-agent-bridge')
export class AiAgentBridgeController {
  constructor(
    private readonly bridgeService: AiAgentBridgeService,
    private readonly sandboxService: AgentToolSandboxService,
  ) {}

  @Get(':shopId/connections')
  @RequireShopPermissions(PermissionCodeEnum.AI_AGENT_BRIDGE_CONFIGURE)
  @ApiOperation({ summary: 'F08.1: Danh sách kết nối Local AI Agent của shop' })
  async listConnections(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.bridgeService.listConnections(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched AI agent connections successfully',
      data,
    };
  }

  @Post(':shopId/connections')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.AI_AGENT_BRIDGE_CONFIGURE)
  @ApiOperation({ summary: 'F08.1: Tạo mới hoặc cập nhật cầu nối Local AI Agent' })
  async upsertConnection(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: UpsertAiAgentConnectionDto,
  ): Promise<DBaseRes> {
    const data = await this.bridgeService.upsertConnection(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Upserted AI agent connection successfully',
      data,
    };
  }

  @Post(':shopId/connections/:connectionId/rotate-key')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.AI_AGENT_BRIDGE_CONFIGURE)
  @ApiOperation({ summary: 'F08.1: Cấp mới khóa kết nối x-agent-key cho /agent-bridge' })
  async rotateKey(
    @Param('shopId') shopId: string,
    @Param('connectionId') connectionId: string,
    @Req() req: AuthedReq,
  ): Promise<DBaseRes> {
    const data = await this.bridgeService.rotateAgentKey(shopId, connectionId, req.user.id);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Rotated AI agent connection key successfully',
      data,
    };
  }

  @Post(':shopId/sandbox/execute')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.AI_AGENT_BRIDGE_CONFIGURE)
  @ApiOperation({ summary: 'F08.2: Chạy thử 1 trong 8 công cụ Hộp cát AgentToolSandbox' })
  async executeSandboxTool(
    @Param('shopId') shopId: string,
    @Body() dto: ExecuteSandboxToolDto,
  ): Promise<DBaseRes> {
    const data = await this.sandboxService.executeTool({
      shopId,
      connectionId: dto.connectionId,
      toolName: dto.toolName,
      args: dto.argumentsPayload,
    });
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Executed AI sandbox tool successfully',
      data,
    };
  }

  @Get(':shopId/knowledge-docs')
  @RequireShopPermissions(PermissionCodeEnum.AI_KNOWLEDGE_BASE_MANAGE)
  @ApiOperation({ summary: 'F08.3: Danh sách tài liệu tri thức RAG của shop' })
  async listKnowledgeDocs(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.bridgeService.listKnowledgeDocs(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched AI knowledge documents successfully',
      data,
    };
  }

  @Post(':shopId/knowledge-docs')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.AI_KNOWLEDGE_BASE_MANAGE)
  @ApiOperation({ summary: 'F08.3: Thêm mới hoặc cập nhật tài liệu tri thức RAG' })
  async upsertKnowledgeDoc(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: UpsertAiKnowledgeDocDto,
  ): Promise<DBaseRes> {
    const data = await this.bridgeService.upsertKnowledgeDoc(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Upserted AI knowledge document successfully',
      data,
    };
  }

  @Patch(':shopId/conversations/:conversationId/mode')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.AI_AGENT_BRIDGE_CONFIGURE)
  @ApiOperation({ summary: 'F08.4: Chuyển đổi chế độ AI (HUMAN_ONLY / COPILOT / AUTOPILOT)' })
  async updateConversationAiMode(
    @Param('shopId') shopId: string,
    @Param('conversationId') conversationId: string,
    @Body() dto: UpdateConversationAiModeDto,
  ): Promise<DBaseRes> {
    const data = await this.bridgeService.updateConversationAiMode(
      shopId,
      conversationId,
      dto.aiHandlingMode,
    );
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Updated conversation AI handling mode successfully',
      data,
    };
  }

  @Post(':shopId/copilot/draft-request')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.AI_AGENT_BRIDGE_CONFIGURE)
  @ApiOperation({ summary: 'F08.4: Yêu cầu Local AI Agent soạn gợi ý trả lời cho hội thoại' })
  async requestCopilotDraft(
    @Param('shopId') shopId: string,
    @Body() dto: RequestAiCopilotDraftDto,
  ): Promise<DBaseRes> {
    const data = await this.bridgeService.dispatchCopilotDraftRequest(shopId, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Dispatched AI copilot draft request successfully',
      data,
    };
  }

  @Post(':shopId/connections/:connectionId/draft-callback')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.AI_AGENT_BRIDGE_CONFIGURE)
  @ApiOperation({ summary: 'F08.4: Nhận callback gợi ý trả lời từ Local AI Agent (HTTP mode)' })
  async submitDraftCallback(
    @Param('shopId') shopId: string,
    @Param('connectionId') connectionId: string,
    @Body() dto: SubmitLocalAgentDraftCallbackDto,
  ): Promise<DBaseRes> {
    const data = await this.bridgeService.handleLocalAgentDraftCallback(shopId, connectionId, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Processed AI agent draft callback successfully',
      data,
    };
  }
}
