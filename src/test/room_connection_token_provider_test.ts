import { expect } from "chai";
import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { SignJWT, jwtVerify } from "jose";
import { RoomClient } from "../room-client.js";
import { RoomException } from "../requirement.js";
import { WebSocketClientProtocol } from "../protocol.js";
import { roomConnectionTokenProvider } from "../room-connection-token-provider.js";
import { Meshagent } from "../meshagent-client.js";
import { packMessage } from "../utils.js";

const connection = (jwt: string) => ({ jwt, projectId: "project", roomName: "room", roomUrl: "ws://127.0.0.1:1" });

function send(socket: WebSocket, id: number, type: string, data: Record<string, unknown>): void {
  const header = Buffer.alloc(16);
  header.writeUInt32BE(id, 4);
  header.writeUInt32BE(1, 12);
  socket.send(Buffer.concat([header, Buffer.from(type)]));
  const part = Buffer.alloc(12);
  part.writeUInt32BE(id, 4);
  part.writeUInt32BE(1, 8);
  socket.send(Buffer.concat([part, packMessage(data)]));
}

describe("account participant token renewal", () => {
  it("reauthorizes after disconnect and never reuses the expired token", async function (this: Mocha.Context) {
    this.timeout(5000);
    const secret = new TextEncoder().encode("test-signing-secret-at-least-32-bytes");
    const issue = (id: string, expires: number) => new SignJWT({ jti: id }).setProtectedHeader({ alg: "HS256" }).setExpirationTime(expires).sign(secret);
    const first = await issue("first", Math.floor(Date.now() / 1000) + 2);
    const server = createServer();
    const sockets = new WebSocketServer({ noServer: true });
    server.on("upgrade", (request, socket, head) => {
      const token = request.headers.authorization?.replace(/^Bearer /, "") ?? "";
      void jwtVerify(token, secret).then(() => {
        sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit("connection", ws, request));
      }).catch(() => { socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"); });
    });
    const observed: string[] = [];
    sockets.on("connection", (socket, request) => {
      observed.push(request.headers.authorization ?? "");
      send(socket, 0, "room_ready", { room_name: "room", room_url: "/room", session_id: "session" });
      send(socket, 1, "connected", { type: "init", participantId: "account-one", attributes: { name: "account-one" } });
      if (observed.length === 1) setTimeout(() => socket.close(1012, "restart"), 2100);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address == null || typeof address === "string") throw new Error("missing address");
    const initial = { ...connection(first), roomUrl: `ws://127.0.0.1:${address.port}` };
    let issued = 0;
    let renewed = "";
    const provider = roomConnectionTokenProvider(initial, async () => {
      renewed = await issue(`fresh-${++issued}`, Math.floor(Date.now() / 1000) + 60);
      return { ...initial, jwt: renewed };
    });
    const room = new RoomClient({ protocolFactory: WebSocketClientProtocol.createFactory({ url: initial.roomUrl, tokenProvider: provider }), reconnectTimeout: 2000 });
    const reconnected = new Promise<void>((resolve) => room.on("reconnected", () => resolve()));
    try {
      await room.start();
      await reconnected;
      expect(issued).to.equal(1);
      expect(observed).to.deep.equal([`Bearer ${first}`, `Bearer ${renewed}`]);
      expect(room.protocol.token).to.equal(renewed);
      try { await jwtVerify(first, secret); throw new Error("expected expired JWT"); }
      catch (error) { expect(error).to.have.property("code", "ERR_JWT_EXPIRED"); }
    } finally {
      room.dispose();
      for (const socket of sockets.clients) socket.terminate();
      await new Promise<void>((resolve) => sockets.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  for (const changed of [{ projectId: "other" }, { roomName: "other" }, { roomUrl: "ws://other.test" }, { jwt: "" }]) {
    it(`rejects changed targets or empty tokens ${JSON.stringify(changed)}`, async () => {
      const provider = roomConnectionTokenProvider(connection("first"), async () => ({ ...connection("fresh"), ...changed }));
      expect(await provider()).to.equal("first");
      try { await provider(); throw new Error("expected denial"); }
      catch (error) { expect(error).to.be.instanceOf(RoomException); }
    });
  }

  for (const status of [401, 403, 404, 423]) {
    it(`stops when the issuer returns HTTP ${status}`, async () => {
      let calls = 0;
      const api = new Meshagent({ baseUrl: "https://example.test", token: "account-token", fetch: async () => {
        calls++;
        return new Response("revoked", { status });
      }});
      const provider = roomConnectionTokenProvider(connection("first"), () => api.connectRoom("project", "room"));
      await provider();
      const room = new RoomClient({ protocolFactory: WebSocketClientProtocol.createFactory({ url: connection("first").roomUrl, tokenProvider: provider }) });
      try { await room.start(); throw new Error("expected denial"); }
      catch (error) { expect(error).to.have.property("statusCode", status); expect(calls).to.equal(1); }
      finally { room.dispose(); }
    });
  }
});
