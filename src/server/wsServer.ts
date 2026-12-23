import type { Server as HttpServer } from 'node:http';
import { and, eq, gt } from 'drizzle-orm';
import { WebSocket, WebSocketServer } from 'ws';
import { db } from '../db/index.ts';
import { nexusAuditLogs, nexusUsers, nexusWsTickets } from '../db/schema.ts';
import { sha256Hex } from './cryptoAuth.ts';
import { verifyTokenAgainstDbJwks } from './jwtService.ts';

interface AuthenticatedClient {
  ws: WebSocket;
  userId: number;
  username: string;
  scopes: string[];
  connectedAt: string;
}

const clients = new Set<AuthenticatedClient>();

function extractBearerSubprotocol(headerValue: string | undefined): { token: string; subprotocol: string } | null {
  if (!headerValue) return null;
  for (const rawPart of headerValue.split(',')) {
    const part = rawPart.trim();
    if (part.startsWith('bearer.') && part.length > 7) {
      return { token: part.slice(7), subprotocol: part };
    }
  }
  return null;
}

export function broadcastToUser(userId: number, event: string, payload: Record<string, unknown>): void {
  const message = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  for (const client of clients) {
    if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(message);
    }
  }
}

export function getActiveWsCountForUser(userId: number): number {
  let count = 0;
  for (const c of clients) {
    if (c.userId === userId && c.ws.readyState === WebSocket.OPEN) count++;
  }
  return count;
}

export function attachNexusWebSocketServer(server: HttpServer): void {
  const wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => {
      for (const p of protocols) {
        if (p.startsWith('bearer.')) return p;
      }
      return false;
    },
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/api/v10/ws') {
      // Leave Vite HMR or other upgrade paths untouched
      return;
    }

    // Explicitly block permanent JWTs in query parameters (?token= / ?access_token=)
    if (reqUrl.searchParams.has('token') || reqUrl.searchParams.has('access_token')) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const rawTicket = reqUrl.searchParams.get('ticket') || '';
    const bearerProto = extractBearerSubprotocol(
      typeof req.headers['sec-websocket-protocol'] === 'string'
        ? req.headers['sec-websocket-protocol']
        : undefined
    );

    if (!rawTicket && !bearerProto) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    void (async () => {
      try {
        let userId: number;
        let username: string;
        let scopes: string[];
        let authMethod: 'ws_ticket' | 'sec_websocket_protocol_jwt';

        if (rawTicket) {
          const ticketHash = sha256Hex(rawTicket);
          const now = new Date();
          // Atomic single-use ticket consumption (PostgreSQL equivalent of Redis/Valkey GETDEL)
          const consumed = await db
            .update(nexusWsTickets)
            .set({ consumed: true })
            .where(
              and(
                eq(nexusWsTickets.ticketHash, ticketHash),
                eq(nexusWsTickets.consumed, false),
                gt(nexusWsTickets.expiresAt, now)
              )
            )
            .returning();

          if (consumed.length === 0) {
            await db.insert(nexusAuditLogs).values({
              action: 'ws_ticket_rejected',
              resource: '/api/v10/ws',
              outcome: 'deny',
              detail: { reason: 'missing_expired_or_replayed_ticket' },
              ipAddress: req.socket.remoteAddress || '',
            });
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }

          const ticketRow = consumed[0];
          const userRows = await db
            .select({ id: nexusUsers.id, username: nexusUsers.username, isActive: nexusUsers.isActive })
            .from(nexusUsers)
            .where(eq(nexusUsers.id, ticketRow.userId))
            .limit(1);

          if (userRows.length === 0 || !userRows[0].isActive) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }

          userId = userRows[0].id;
          username = userRows[0].username;
          scopes = ticketRow.scopes;
          authMethod = 'ws_ticket';
        } else {
          const verified = await verifyTokenAgainstDbJwks(bearerProto!.token);
          if (!verified.valid || !verified.payload) {
            await db.insert(nexusAuditLogs).values({
              action: 'ws_bearer_rejected',
              resource: '/api/v10/ws',
              outcome: 'deny',
              detail: { reason: verified.reason || 'invalid_jwt' },
              ipAddress: req.socket.remoteAddress || '',
            });
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }
          const sub = typeof verified.payload.sub === 'string' ? verified.payload.sub : '';
          const userRows = await db
            .select({ id: nexusUsers.id, username: nexusUsers.username, isActive: nexusUsers.isActive })
            .from(nexusUsers)
            .where(eq(nexusUsers.username, sub))
            .limit(1);

          if (userRows.length === 0 || !userRows[0].isActive) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }

          userId = userRows[0].id;
          username = userRows[0].username;
          scopes = Array.isArray(verified.payload.scopes)
            ? verified.payload.scopes.filter((s): s is string => typeof s === 'string')
            : [];
          authMethod = 'sec_websocket_protocol_jwt';
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
          const entry: AuthenticatedClient = {
            ws,
            userId,
            username,
            scopes,
            connectedAt: new Date().toISOString(),
          };
          clients.add(entry);

          ws.send(
            JSON.stringify({
              event: 'auth:connected',
              payload: {
                username,
                scopes,
                authMethod,
                activeConnections: getActiveWsCountForUser(userId),
                note:
                  authMethod === 'ws_ticket'
                    ? 'Authenticated via single-use PostgreSQL WS ticket.'
                    : 'Authenticated via Sec-WebSocket-Protocol RS256 JWT.',
              },
              timestamp: entry.connectedAt,
            })
          );

          ws.on('message', (data) => {
            try {
              const raw = data.toString('utf8');
              const parsed = JSON.parse(raw) as { type?: string; text?: string };
              if (parsed.type === 'ping') {
                ws.send(
                  JSON.stringify({
                    event: 'pong',
                    payload: { activeConnections: getActiveWsCountForUser(userId) },
                    timestamp: new Date().toISOString(),
                  })
                );
                return;
              }
              ws.send(
                JSON.stringify({
                  event: 'message:ack',
                  payload: {
                    echo: typeof parsed.text === 'string' ? parsed.text.slice(0, 500) : '',
                    user: username,
                  },
                  timestamp: new Date().toISOString(),
                })
              );
            } catch {
              ws.send(
                JSON.stringify({
                  event: 'error',
                  payload: { message: 'Expected valid JSON frame.' },
                  timestamp: new Date().toISOString(),
                })
              );
            }
          });

          ws.on('close', () => {
            clients.delete(entry);
          });
        });
      } catch (err) {
        console.error('WebSocket upgrade auth failed:', err);
        socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
        socket.destroy();
      }
    })();
  });
}
