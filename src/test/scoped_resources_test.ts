import assert from "node:assert/strict";
import { once } from "node:events";
import { WebSocketServer } from "ws";
import { BinaryContent, FileContent, LinkContent, Meshagent, RoomToolkitError } from "../index.js";
import { packMessage } from "../utils.js";

describe("Scoped room and agent management", () => {
    it("uses native HTTP for toolkit files and links", async () => {
        const api = new Meshagent({ baseUrl: "https://example.test", token: "oauth-token", fetch: async (url, init) => {
            const headers = new Headers(init?.headers);
            assert.equal(init?.method, "POST");
            assert.equal(headers.get("Accept"), "*/*");
            if (String(url).endsWith("/file")) {
                assert.equal(headers.get("Content-Type"), "image/png");
                assert.equal(headers.get("Content-Disposition"), "attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.png");
                assert.deepEqual(new Uint8Array(init?.body as ArrayBuffer), new Uint8Array([0, 255]));
                return new Response(new Uint8Array([1, 2]), { headers: {
                    "Content-Type": "image/png", "Content-Disposition": "inline; filename*=UTF-8''r%C3%A9sum%C3%A9.png",
                } });
            }
            assert.equal(headers.get("Content-Type"), "application/json");
            return Response.json({ linkset: [{ item: [{ href: "https://example.test/file", title: "File" }] }] },
                { headers: { "Content-Type": "application/linkset+json" } });
        } });
        const toolkit = api.room({ projectId: "p", name: "room" }).toolkit("helpers");
        const file = await toolkit.invoke("file", new FileContent({ name: "résumé.png", mimeType: "image/png", data: new Uint8Array([0, 255]) }), { transport: "http" });
        assert.deepEqual(file, new FileContent({ name: "résumé.png", mimeType: "image/png", data: new Uint8Array([1, 2]) }));
        assert.deepEqual(await toolkit.invoke("link", {}, { transport: "http" }), new LinkContent({ url: "https://example.test/file", name: "File" }));
    });

    it("uses the selected resource for telemetry, storage volumes, and routes", async () => {
        const api = new Meshagent({ baseUrl: "https://example.test", token: "oauth-token", fetch: async (resource, init) => {
            assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer oauth-token");
            const url = new URL(String(resource));
            switch (url.pathname) {
                case "/accounts/projects/p/rooms/room%20name/services/deployment/telemetry/logs":
                    return Response.json({ logs: [{ message: "invoked" }] });
                case "/accounts/projects/p/rooms/room%20name/volumes/volume%2F1":
                    assert.equal(init?.method, "PATCH");
                    assert.deepEqual(JSON.parse(String(init?.body)), { max_size_mb: 2048 });
                    return Response.json({ id: "volume/1", max_size_mb: 2048 });
                case "/accounts/projects/p/agents/assistant/routes":
                    assert.equal(url.searchParams.get("count"), "1");
                    return Response.json({ routes: [], total: 0 });
                default:
                    throw new Error(`Unexpected API request ${url}`);
            }
        } });
        const room = api.room({ projectId: "p", name: "room name" });
        assert.deepEqual(await room.listServiceTelemetry("deployment", "logs"), [{ message: "invoked" }]);
        assert.equal((await room.expandVolume("volume/1", 2048)).max_size_mb, 2048);
        assert.deepEqual(await api.agent({ projectId: "p", name: "assistant" }).listRoutes({ count: 1 }), []);
    });

    it("passes OAuth directly to a toolkit and surfaces errors after streamed content", async () => {
        const api = new Meshagent({ baseUrl: "https://example.test", token: "oauth-token", fetch: async (url, init) => {
            assert.equal(url, "https://example.test/projects/p/rooms/room/toolkits/helpers/tools/run");
            assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer oauth-token");
            assert.equal(new Headers(init?.headers).get("Accept"), "text/event-stream");
            const frames = [
                { content: { type: "control", method: "open" } },
                { content: { type: "binary" }, data: "Af8=" },
                { content: { type: "control", method: "close", error: { status: 403, code: "permission_denied", message: "Denied" } } },
            ];
            return new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(""),
                { headers: { "Content-Type": "text/event-stream" } });
        } });
        const result = await api.room({ projectId: "p", name: "room" }).toolkit("helpers").invoke("run", {});
        assert.ok(Symbol.asyncIterator in result);
        const chunks = result[Symbol.asyncIterator]();
        assert.ok((await chunks.next()).value instanceof BinaryContent);
        await assert.rejects(() => chunks.next(), (error: unknown) =>
            error instanceof RoomToolkitError && error.status === 403 && error.code === "permission_denied");
    });

    it("preserves a toolkit rejection before SSE or WebSocket output", async () => {
        const failure = { status: 404, code: "not_found", message: "Tool not found" };
        const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
        server.on("connection", socket => {
            socket.send(packMessage({ type: "control", method: "close", error: failure }));
            socket.close();
        });
        try {
            await once(server, "listening");
            const address = server.address();
            assert.ok(address && typeof address !== "string");
            const api = new Meshagent({
                baseUrl: `http://127.0.0.1:${address.port}`,
                fetch: async () => Response.json({ error: failure }, { status: 404 }),
            });
            const toolkit = api.room({ projectId: "p", name: "room" }).toolkit("helpers");
            for (const transport of ["sse", "websocket"] as const) {
                await assert.rejects(() => toolkit.invoke("missing", {}, { transport }), (error: unknown) =>
                    error instanceof RoomToolkitError && error.status === 404 && error.code === "not_found" && error.message === failure.message);
            }
        } finally {
            for (const socket of server.clients) socket.terminate();
            await new Promise<void>(resolve => server.close(() => resolve()));
        }
    });
});
