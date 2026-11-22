import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketServer,
} from '@nestjs/websockets';

import { Server, Socket } from 'socket.io';
import { AppGateway } from 'src/common/decorators/app-gateway.decorator';
import { AiSandboxToolNameEnum } from 'src/common/enum/ai-agent-bridge.enum';
import { RealtimeEmitterService } from 'src/common/websocket/realtime-emitter.service';

import { AgentToolSandboxService } from './services/agent-tool-sandbox.service';
import { AiAgentBridgeService } from './services/ai-agent-bridge.service';

interface AgentSocketData {
  connectionId: string;
  shopId: string;
  name: string;
}

@AppGateway('agent-bridge')
export class AiAgentBridgeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(AiAgentBridgeGateway.name);

  constructor(
    private readonly bridgeService: AiAgentBridgeService,
    private readonly sandboxService: AgentToolSandboxService,
    private readonly realtimeEmitter: RealtimeEmitterService,
  ) {}

  afterInit(server: Server): void {
    this.realtimeEmitter.registerServer('agent-bridge', server);
  }

  async handleConnection(client: Socket): Promise<void> {
    const rawKey =
      (client.handshake.auth?.agentKey as string | undefined) ||
      (client.handshake.headers['x-agent-key'] as string | undefined) ||
      '';

    const connection = await this.bridgeService.authenticateByAgentKey(rawKey);
    if (!connection) {
      client.emit('agent:error', { message: 'Invalid x-agent-key' });
      client.disconnect(true);
      return;
    }

    const data: AgentSocketData = {
      connectionId: connection.id,
      shopId: connection.shopId,
      name: connection.name,
    };
    client.data = data;
    await client.join(`agent:${connection.id}`);
    await client.join(`shop-agents:${connection.shopId}`);
    await this.bridgeService.markAgentOnline(connection.id, client.id);

    client.emit('agent:connected', {
      connectionId: connection.id,
      shopId: connection.shopId,
      allowedTools: connection.allowedToolsJson,
    });
    this.logger.log(`Local AI Agent connected: ${connection.name} (${connection.id})`);
  }

  async handleDisconnect(client: Socket): Promise<void> {
    const data = client.data as AgentSocketData | undefined;
    if (data?.connectionId) {
      await this.bridgeService.markAgentOffline(data.connectionId);
      this.logger.log(`Local AI Agent disconnected: ${data.name} (${data.connectionId})`);
    }
  }

  @SubscribeMessage('agent:execute_tool')
  async handleExecuteTool(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: { requestId: string; toolName: AiSandboxToolNameEnum; args: Record<string, unknown> },
  ): Promise<void> {
    const data = client.data as AgentSocketData | undefined;
    if (!data) return;

    try {
      const output = await this.sandboxService.executeTool({
        shopId: data.shopId,
        connectionId: data.connectionId,
        toolName: body.toolName,
        args: body.args ?? {},
      });
      client.emit('agent:tool_result', {
        requestId: body.requestId,
        ok: true,
        data: output.result,
      });
    } catch (err) {
      client.emit('agent:tool_result', {
        requestId: body.requestId,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  @SubscribeMessage('agent:draft_response')
  async handleDraftResponse(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      conversationId: string;
      draftText: string;
      confidence: number;
      usedTools?: string[];
      citedKnowledgeTitles?: string[];
    },
  ): Promise<void> {
    const data = client.data as AgentSocketData | undefined;
    if (!data) return;

    await this.bridgeService.handleLocalAgentDraftCallback(data.shopId, data.connectionId, body);
  }
}
