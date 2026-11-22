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
import { DBaseRes } from 'src/dto/base-res.dto';
import {
  ConvertLiveCartToOrderDto,
  CreateLivestreamSessionDto,
  IngestLiveCommentDto,
  SpinLuckyWheelDto,
  UpdateLivestreamSyntaxRulesDto,
} from 'src/dto/livestream/livestream.dto';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import {
  RequireShopPermissions,
  ShopPermissionGuard,
} from 'src/modules/iam/guards/shop-permission.guard';
import { FieldLevelSecurityInterceptor } from 'src/modules/iam/interceptors/field-level-security.interceptor';

import { LivestreamConsoleService } from './services/livestream-console.service';

type AuthedReq = Request & { user: { id: string } };

@ApiTags('M09/M13 Livestream Console: Auto-Hide <500ms, Auto-Print K80 <1s & Lucky Wheel')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, ShopPermissionGuard)
@UseInterceptors(FieldLevelSecurityInterceptor)
@Controller('livestream')
export class LivestreamController {
  constructor(private readonly livestreamService: LivestreamConsoleService) {}

  @Get(':shopId/sessions')
  @RequireShopPermissions(PermissionCodeEnum.LIVESTREAM_CONSOLE_OPERATE)
  @ApiOperation({ summary: 'F09.1: Danh sách phiên Livestream của shop' })
  async listSessions(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.livestreamService.listSessions(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched livestream sessions successfully',
      data,
    };
  }

  @Post(':shopId/sessions')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.LIVESTREAM_CONSOLE_OPERATE)
  @ApiOperation({ summary: 'F09.1: Khởi tạo phiên Livestream mới' })
  async createSession(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: CreateLivestreamSessionDto,
  ): Promise<DBaseRes> {
    const data = await this.livestreamService.createSession(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Created livestream session successfully',
      data,
    };
  }

  @Patch(':shopId/sessions/:sessionId/syntax-rules')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.LIVESTREAM_SYNTAX_CONFIG)
  @ApiOperation({ summary: 'F09.2: Cập nhật mã cú pháp chốt đơn ghim trên sóng Live' })
  async updateSyntaxRules(
    @Param('shopId') shopId: string,
    @Param('sessionId') sessionId: string,
    @Req() req: AuthedReq,
    @Body() dto: UpdateLivestreamSyntaxRulesDto,
  ): Promise<DBaseRes> {
    const data = await this.livestreamService.updateSyntaxRules(
      shopId,
      sessionId,
      req.user.id,
      dto,
    );
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Updated livestream syntax rules successfully',
      data,
    };
  }

  @Get(':shopId/sessions/:sessionId/carts')
  @RequireShopPermissions(PermissionCodeEnum.LIVESTREAM_CONSOLE_OPERATE)
  @ApiOperation({ summary: 'F09.2: Danh sách giỏ hàng tự động gom trong phiên Live' })
  async listSessionCarts(
    @Param('shopId') shopId: string,
    @Param('sessionId') sessionId: string,
  ): Promise<DBaseRes> {
    const data = await this.livestreamService.listSessionCarts(shopId, sessionId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched livestream session carts successfully',
      data,
    };
  }

  @Post(':shopId/sessions/:sessionId/comments/ingest')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.LIVESTREAM_CONSOLE_OPERATE)
  @ApiOperation({
    summary: 'F09.1/F13.6: Tiếp nhận bình luận Live, ẩn SĐT <500ms & bắn in nhiệt K80 <1s',
  })
  async ingestLiveComment(
    @Param('shopId') shopId: string,
    @Param('sessionId') sessionId: string,
    @Body() dto: IngestLiveCommentDto,
  ): Promise<DBaseRes> {
    const data = await this.livestreamService.ingestLiveComment(shopId, sessionId, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Ingested livestream comment successfully',
      data,
    };
  }

  @Post(':shopId/sessions/:sessionId/lucky-wheel/spin')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.LIVESTREAM_CONSOLE_OPERATE)
  @ApiOperation({ summary: 'F13.5: Quay vòng quay may mắn trên sóng & tự cộng quà 0đ' })
  async spinLuckyWheel(
    @Param('shopId') shopId: string,
    @Param('sessionId') sessionId: string,
    @Body() dto: SpinLuckyWheelDto,
  ): Promise<DBaseRes> {
    const data = await this.livestreamService.spinLuckyWheel(shopId, sessionId, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Spun livestream lucky wheel successfully',
      data,
    };
  }

  @Post(':shopId/carts/:cartId/convert-order')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.LIVESTREAM_CONSOLE_OPERATE)
  @ApiOperation({ summary: 'F09.2: Chuyển giỏ hàng phiên Live thành Đơn hàng POS chính thức' })
  async convertCartToOrder(
    @Param('shopId') shopId: string,
    @Param('cartId') cartId: string,
    @Req() req: AuthedReq,
    @Body() dto: ConvertLiveCartToOrderDto,
  ): Promise<DBaseRes> {
    const data = await this.livestreamService.convertLiveCartToPosOrder(
      shopId,
      cartId,
      req.user.id,
      dto,
    );
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Converted livestream cart to POS order successfully',
      data,
    };
  }
}
