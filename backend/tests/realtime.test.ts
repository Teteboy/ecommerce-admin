import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import { io as client, Socket } from 'socket.io-client';
import { app, auth, api, closeDb, createProduct, createUser, login, resetDb, userWithToken } from './helpers';
import { attachRealtime, closeRealtime } from '../src/realtime';

let server: HttpServer;
let url: string;
let token: string;

beforeAll(async () => {
  await resetDb();
  token = (await userWithToken('manager')).token;
  server = createServer(app);
  attachRealtime(server);
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await closeRealtime();
  await new Promise((r) => server.close(r));
  await closeDb();
});

const connect = (auth?: object): Promise<{ socket: Socket; error?: Error }> =>
  new Promise((resolve) => {
    const socket = client(url, { transports: ['websocket'], auth, reconnection: false });
    socket.on('connect', () => resolve({ socket }));
    socket.on('connect_error', (error) => resolve({ socket, error }));
  });

describe('Socket.IO (SEC-08)', () => {
  it('refuses connections without a valid token', async () => {
    const none = await connect();
    expect(none.error?.message).toBe('unauthorized');
    const bad = await connect({ token: 'not-a-jwt' });
    expect(bad.error?.message).toBe('unauthorized');
    none.socket.close();
    bad.socket.close();
  });

  it('refuses accounts that must change their password', async () => {
    const u = await createUser('manager', { mustChange: true });
    const t = await login(u.email);
    const res = await connect({ token: t });
    expect(res.error?.message).toBe('unauthorized');
    res.socket.close();
  });

  it('delivers events to authenticated staff only, without personal data', async () => {
    const { socket } = await connect({ token });
    const anon = await connect();
    const received = new Promise<any>((resolve) => socket.on('product:updated', resolve));
    let anonymousGotIt = false;
    anon.socket.on('product:updated', () => (anonymousGotIt = true));
    socket.emit('join-admin'); // legacy client event is ignored, rooms are server-side
    const p = await createProduct();
    await api().patch(`/api/products/${p}`).set(auth(token)).send({ price: 2 });
    expect(await received).toEqual({ productId: p });
    expect(anonymousGotIt).toBe(false);
    socket.close();
    anon.socket.close();
  });
});
