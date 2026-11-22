/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';

import { RedisModule } from '@nestjs-modules/ioredis';

import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './config/databases/database.module';
import { envs } from './config/envs';
import googleOauthConfig from './config/oauth/google-oauth.config';
import { redisConfig, redisOption } from './config/redis/redis.config';
import { TunnelGatewayModule } from './config/tunnel/tunnel.module';
import { AiAgentBridgeModule } from './modules/ai-agent-bridge/ai-agent-bridge.module';
import { AuthModule } from './modules/auth/auth.module';
import { AutomationOrchestrationModule } from './modules/automation-orchestration/automation-orchestration.module';
import { BotAutomationModule } from './modules/bot-automation/bot-automation.module';
import { CatalogPosModule } from './modules/catalog-pos/catalog-pos.module';
import { ChannelsModule } from './modules/channels/channels.module';
import { ChatModule } from './modules/chat/chat.module';
import { ContactsModule } from './modules/contacts/contacts.module';
import { CrmModule } from './modules/crm/crm.module';
import { FilesModule } from './modules/files/files.module';
import { IamModule } from './modules/iam/iam.module';
import { LivestreamModule } from './modules/livestream/livestream.module';
import { MailModule } from './modules/mail/mail.module';
import { MediaModule } from './modules/media/media.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OmsModule } from './modules/oms/oms.module';
import { ProcurementFinanceModule } from './modules/procurement-finance/procurement-finance.module';
import { StorageModule } from './modules/storage/storage.module';
import { TagsModule } from './modules/tags/tags.module';
import { UserModule } from './modules/user/user.module';
import { parseExpiresIn } from './utils';

@Module({
  imports: [
    ConfigModule.forRoot({
      cache: true,
      isGlobal: true,
      load: [googleOauthConfig],
    }),
    ScheduleModule.forRoot(),
    RedisModule.forRoot(redisOption),
    BullModule.forRoot({
      redis: {
        host: redisConfig.host,
        port: Number(redisConfig.port),
        password: redisConfig.password,
      },
    }),
    JwtModule.register({
      global: true,
      secret: envs.jwtSecret,
      signOptions: { expiresIn: parseExpiresIn(envs.jwtExpiresIn) as any },
    }),
    EventEmitterModule.forRoot({
      global: true,
      wildcard: true,
      delimiter: '.',
    }),
    TunnelGatewayModule,
    DatabaseModule,
    StorageModule,
    FilesModule,
    MediaModule,
    IamModule,
    ChannelsModule,
    CrmModule,
    CatalogPosModule,
    TagsModule,
    AuthModule,
    UserModule,
    MailModule,
    ChatModule,
    ContactsModule,
    NotificationsModule,
    OmsModule,
    AiAgentBridgeModule,
    BotAutomationModule,
    LivestreamModule,
    ProcurementFinanceModule,
    AutomationOrchestrationModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
