/**
 * Real-time events (SEC-08, BUG-07).
 *
 * - Every socket must present a valid dashboard JWT (`auth.token` in the handshake);
 *   the same checks as HTTP apply (signature, expiry, active user, token version).
 * - Sockets are placed in rooms server-side by role. Clients cannot choose rooms;
 *   the legacy `join-admin` event is ignored.
 * - Events are emitted to rooms only, never to every connected socket.
 * - Payloads carry identifiers and status values only — no personal data.
 * - Event names are defined once here and mirrored in the dashboard (`src/realtime/events.ts`).
 */
import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import config from './config/env';
import { resolveTokenUser, AuthUser, Role } from './middleware/auth';
import logger from './lib/logger';

export const EVENTS = {
  productCreated: 'product:created',
  productUpdated: 'product:updated',
  productDeleted: 'product:deleted',
  orderCreated: 'order:created',
  orderUpdated: 'order:updated',
  stockLow: 'inventory:low-stock',
} as const;

export type EventName = (typeof EVENTS)[keyof typeof EVENTS];

const STAFF_ROOM = 'role:staff';
const roleRoom = (role: Role) => `role:${role}`;

let io: Server | null = null;

export function attachRealtime(server: HttpServer): Server {
  io = new Server(server, {
    cors: { origin: config.http.corsOrigins, methods: ['GET', 'POST'] },
    maxHttpBufferSize: 10_000, // clients do not need to send payloads
  });

  io.use(async (socket, next) => {
    try {
      const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null;
      const user = token ? await resolveTokenUser(token) : null;
      // Accounts that must change their password get no live data until they do (SEC-03).
      if (!user || user.mustChangePassword) return next(new Error('unauthorized'));
      socket.data.user = user;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as AuthUser;
    socket.join([STAFF_ROOM, roleRoom(user.role), `user:${user.id}`]);
    // Clients may not send events that change state; anything they emit is ignored.
    socket.onAny((event) => logger.debug({ event }, 'Ignored client socket event'));
  });

  return io;
}

/** Emits to all authenticated staff, or to the given roles only. No-op when sockets are not attached (tests, CLI). */
export function emitToStaff(event: EventName, payload: Record<string, string | number | boolean | null>, roles?: Role[]) {
  if (!io) return;
  if (roles?.length) io.to(roles.map(roleRoom)).emit(event, payload);
  else io.to(STAFF_ROOM).emit(event, payload);
}

/** Forces a user's sockets to disconnect, e.g. after deactivation or password reset. */
export function disconnectUser(userId: string) {
  io?.in(`user:${userId}`).disconnectSockets(true);
}

export function closeRealtime(): Promise<void> {
  return new Promise((resolve) => (io ? io.close(() => resolve()) : resolve()));
}
