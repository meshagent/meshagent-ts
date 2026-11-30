import { expect } from "chai";
import { once } from "node:events";
import { WebSocketServer } from "ws";

import { Meshagent, RoomToolkitError, RouteSpec, ServiceSpec, ServiceTemplateSpec } from "../index.js";
import { BinaryContent, JsonContent, TextContent, unpackContent } from "../response.js";

function jsonResponse(body: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
        text: async () => JSON.stringify(body),
        arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer,
    } as unknown as Response;
}

describe("service_spec_test", () => {
    it("uses same-origin credentials for room and agent site resources", async () => {
        const calls: string[] = [];
        const api = new Meshagent({
            baseUrl: "https://site.example",
            token: "unrelated-account-token",
            fetch: async (url, init) => {
                const request = new URL(String(url));
                calls.push(request.pathname);
                expect(request.origin).to.equal("https://site.example");
                expect(init?.credentials).to.equal("same-origin");
                expect(new Headers(init?.headers).has("Authorization")).to.equal(false);
                if (request.pathname.endsWith("/datasets")) return Response.json({ tables: ["events"] });
                if (request.pathname.endsWith("/sqlite")) return Response.json({ databases: ["app"] });
                if (request.pathname.endsWith("/files/report")) return new Response("report contents");
                if (request.pathname.endsWith("/queues/jobs")) return Response.json({ ok: true });
                return new Response('event: result\ndata: {"content":{"type":"text","text":"done"}}\n\n'
                    + 'event: close\ndata: {"content":{"type":"control","method":"close"}}\n\n',
                { headers: { "Content-Type": "text/event-stream" } });
            },
        });
        const room = api.room();
        expect(await room.datasets.listTables()).to.deep.equal(["events"]);
        expect(await room.sqlite.listDatabases()).to.deep.equal(["app"]);
        expect(await room.toolkit("helpers").invoke("echo", new TextContent({ text: "start" })))
            .to.deep.equal(new TextContent({ text: "done" }));
        await room.queue("jobs").send({ report: "start" });
        expect(new TextDecoder().decode(await room.files.download("report"))).to.equal("report contents");
        expect(new TextDecoder().decode(await api.agent().files.download("report"))).to.equal("report contents");
        expect(calls).to.deep.equal([
            "/.well-known/meshagent/room/datasets",
            "/.well-known/meshagent/room/sqlite",
            "/.well-known/meshagent/room/toolkits/helpers/tools/echo",
            "/.well-known/meshagent/room/queues/jobs",
            "/.well-known/meshagent/room/files/report",
            "/.well-known/meshagent/agent/files/report",
        ]);
    });

    it("reuses a participant credential for queues and uses the account credential for toolkits", async () => {
        let exchanges = 0;
        let accountToken = "account-token";
        let participant = "";
        const api = new Meshagent({
            baseUrl: "https://api.example",
            tokenProvider: () => accountToken,
            fetch: async (url, init) => {
                const authorization = new Headers(init?.headers).get("Authorization");
                if (String(url).endsWith("/connect")) {
                    ++exchanges;
                    expect(authorization).to.equal(`Bearer ${accountToken}`);
                    participant = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1_000) + 600, accountToken })).toString("base64url")}.signature`;
                    return Response.json({ jwt: participant, room_name: "support", project_id: "project", room_url: "wss://api.example/rooms/support" });
                }
                if (String(url).endsWith("/toolkits")) {
                    expect(authorization).to.equal(`Bearer ${accountToken}`);
                    return Response.json({ toolkits: [] });
                }
                expect(authorization).to.equal(`Bearer ${participant}`);
                return Response.json({ ok: true });
            },
        });
        const room = api.room({ name: "support", projectId: "project" });
        const queue = room.queue("jobs");
        await Promise.all([room.listToolkits(), queue.send({}), queue.send({})]);
        expect(await room.listToolkits()).to.deep.equal([]);
        expect(exchanges).to.equal(1);
        accountToken = "another-account-token";
        expect(await room.listToolkits()).to.deep.equal([]);
        expect(exchanges).to.equal(1);
        await Promise.all([queue.send({}), queue.send({})]);
        expect(exchanges).to.equal(2);
    });

    it("exchanges binary content over the toolkit WebSocket before input closes", async () => {
        const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string") throw new Error("Expected TCP address");
        const offered = new Promise<string | undefined>((resolve) => server.once("connection", (socket, request) => {
            resolve(request.headers["sec-websocket-protocol"]);
            socket.on("message", (data) => {
                if (!Buffer.isBuffer(data)) { socket.terminate(); return; }
                socket.send(unpackContent(data).pack());
            });
        }));
        try {
            const client = new Meshagent({ baseUrl: `http://127.0.0.1:${address.port}`, token: "account-token" });
            const binary = new BinaryContent({ data: new Uint8Array([0, 255]), headers: { part: 1 } });
            let acknowledge!: () => void;
            const firstDelivered = new Promise<void>(resolve => { acknowledge = resolve; });
            async function* input() {
                yield binary;
                await firstDelivered;
                yield new TextContent({ text: "last" });
            }
            const toolkit = client.room({ name: "room", projectId: "project", participantToken: "room-token" }).toolkit("helpers");
            const response = await toolkit.invoke("echo", input());
            if (!(Symbol.asyncIterator in response)) throw new Error("Expected a stream");
            const chunks = [];
            for await (const chunk of response) {
                chunks.push(chunk);
                acknowledge();
            }
            expect(await offered).to.contain("meshagent-room.room-token");
            expect(chunks).to.deep.equal([binary, new TextContent({ text: "last" })]);
        } finally {
            for (const socket of server.clients) socket.terminate();
            await new Promise<void>(resolve => server.close(() => resolve()));
        }
    });
    it("deploys a Python toolkit and calls it with a room token over HTTP", async () => {
        const requests: { url: string; init: RequestInit | undefined }[] = [];
        const client = new Meshagent({
            baseUrl: "http://example.test",
            token: "account-token",
            fetch: async (url, init) => {
                requests.push({ url: String(url), init });
                if (String(url).endsWith("/services")) return jsonResponse({ id: "service-1" });
                if (String(url).endsWith("/toolkits")) {
                    return jsonResponse({ toolkits: [{ name: "helpers", description: "", tools: [tool] }] });
                }
                if (String(url).endsWith("/deny")) {
                    return jsonResponse({ error: { code: "permission_denied", message: "Permission denied" } }, 403);
                }
                return new Response(
                    'event: result\ndata: {"content":{"type":"text","text":"result"}}\n\n'
                    + 'event: close\ndata: {"content":{"type":"control","method":"close"}}\n\n',
                    { headers: { "Content-Type": "text/event-stream" } },
                );
            },
        });
        const tool = { name: "echo", description: "Echo", input_schema: { type: "object" } };
        const manifest: ServiceSpec = {
            version: "v1",
            kind: "Service",
            metadata: { name: "helpers" },
            toolkit: { tools: [{ ...tool, type: "python", source: "async def echo(args):\n    return args" }] },
        };
        expect(await client.createRoomService("project", "room", manifest)).to.equal("service-1");
        expect(JSON.parse(String(requests[0].init?.body))).to.deep.equal({ ...manifest, enabled: true });
        const room = client.room({ name: "room name", projectId: "project", participantToken: "participant-token" });
        const listed = await room.listToolkits();
        expect(listed[0].tools).to.deep.equal([tool]);
        const toolkit = room.toolkit("helpers");
        expect(await toolkit.invoke("echo", { x: 1 }))
            .to.deep.equal(new TextContent({ text: "result" }));
        try {
            await toolkit.invoke("deny", {});
            expect.fail("Expected a permission denial");
        } catch (error) {
            expect(error).to.be.instanceOf(RoomToolkitError);
            expect(error).to.include({ status: 403, code: "permission_denied" });
        }
        expect(requests[2].url).to.equal("http://example.test/projects/project/rooms/room%20name/toolkits/helpers/tools/echo");
        expect(unpackContent(new Uint8Array(requests[2].init?.body as ArrayBuffer)))
            .to.deep.equal(new JsonContent({ json: { x: 1 } }));
        for (const { init } of requests.slice(1)) {
            expect(new Headers(init?.headers).get("authorization")).to.equal("Bearer participant-token");
            expect(init?.redirect).to.equal("error");
        }
    });

    it("publishes protected agent content and rejects service paths before HTTP", async () => {
        const requests: { method: string; body: unknown }[] = [];
        const client = new Meshagent({ baseUrl: "http://example.test", token: "test-token", fetch: async (_url, init) => {
            requests.push({ method: init?.method ?? "GET", body: JSON.parse(String(init?.body)) });
            return jsonResponse({}, 204);
        } });
        const spec: RouteSpec = { version: "v1", kind: "Route", metadata: { name: "agent.example.test" },
            domain: "agent.example.test", backend: { agent: { name: "assistant" } },
            paths: [{ path: "/docs", targetContent: { subpath: "site", index: true, iap: true } }] };
        await client.createRoute({ projectId: "project", spec });
        await client.updateRoute({ projectId: "project", domain: spec.domain, spec });
        await client.createRoute({ projectId: "project", spec: { ...spec, paths: [] } });
        expect(requests).to.have.length(3);
        expect(requests[0].body).to.deep.equal({ spec });
        for (const paths of [[{ targetPort: 80 }], [{ targetContent: {}, unavailable: "error.html" }]]) {
            const invalid = { ...spec, paths } as RouteSpec;
            for (const operation of [() => client.createRoute({ projectId: "project", spec: invalid }),
                () => client.updateRoute({ projectId: "project", domain: spec.domain, spec: invalid })]) {
                let rejected = false;
                try { await operation(); } catch (error) { rejected = true; expect(String(error)).to.contain("RouteSpec agent"); }
                expect(rejected).to.equal(true);
            }
        }
        expect(requests).to.have.length(3);
    });

    it("types room-content route website options", () => {
        const route: RouteSpec = {
            version: "v1",
            kind: "Route",
            metadata: { name: "docs.example.com" },
            domain: "docs.example.com",
            backend: { room: { name: "docs-room" } },
            paths: [{
                path: "/docs",
                targetContent: {
                    subpath: "sites/docs",
                    notFound: "/errors/404.html",
                    index: true,
                    iap: true,
                    compression: "brotli",
                    cors: [{
                        allowedOrigins: ["https://app.example.com"],
                        allowedHeaders: ["Authorization"],
                        exposeHeaders: ["ETag"],
                    }],
                },
            }],
        };

        expect(route.paths?.[0]?.targetContent?.compression).to.equal("brotli");

        const serviceRoute: RouteSpec = {
            ...route,
            paths: [{ targetPort: "web", unavailable: "/errors/unavailable.html" }],
        };
        expect(serviceRoute.paths?.[0]?.unavailable).to.equal("/errors/unavailable.html");
    });

    it("types secret values without legacy identity", () => {
        const service: ServiceSpec = {
            version: "v1",
            kind: "Service",
            metadata: { name: "secret-service" },
            container: {
                image: "meshagent/example",
                run_as: { email: "agent@example.com", scopes: ["secrets:proxy"] },
                environment: [
                    {
                        name: "TOKEN",
                        secret: { id: "secret-1" },
                    },
                ],
            },
        };

        const legacySecretValue: ServiceSpec = {
            version: "v1",
            kind: "Service",
            metadata: { name: "legacy-secret-service" },
            container: {
                image: "meshagent/example",
                run_as: { email: "agent@example.com" },
                environment: [
                    {
                        name: "TOKEN",
                        // @ts-expect-error SecretValue intentionally has no identity field.
                        secret: { id: "secret-1", identity: "agent" },
                    },
                ],
            },
        };
        void legacySecretValue;

        expect(service.container?.run_as).to.deep.equal({ email: "agent@example.com", scopes: ["secrets:proxy"] });
        expect(service.container?.environment?.[0]?.secret).to.deep.equal({ id: "secret-1" });
    });

    it("rejects legacy secret identity at the client boundary", async () => {
        const client = new Meshagent({ baseUrl: "http://example.test", token: "test-token" });
        const service = {
            version: "v1",
            kind: "Service",
            metadata: { name: "legacy-secret-service" },
            container: {
                image: "meshagent/example",
                run_as: { email: "agent@example.com" },
                environment: [
                    {
                        name: "TOKEN",
                        secret: { id: "secret-1", identity: "agent" },
                    },
                ],
            },
        } as unknown as ServiceSpec;

        try {
            await client.createService("project-1", service);
            throw new Error("expected createService to reject");
        } catch (error) {
            expect((error as Error).message).to.equal("unsupported SecretValue fields: identity");
        }
    });

    it("rejects secret values without run_as at the client boundary", async () => {
        const client = new Meshagent({ baseUrl: "http://example.test", token: "test-token" });
        const service: ServiceSpec = {
            version: "v1",
            kind: "Service",
            metadata: { name: "missing-run-as-service" },
            container: {
                image: "meshagent/example",
                environment: [
                    {
                        name: "TOKEN",
                        secret: { id: "secret-1" },
                    },
                ],
            },
        };

        try {
            await client.createService("project-1", service);
            throw new Error("expected createService to reject");
        } catch (error) {
            expect((error as Error).message).to.equal("container.run_as is required when using SecretValue");
        }
    });

    it("supports pull_secret by id and rejects name-based pull secrets", async () => {
        const service: ServiceSpec = {
            version: "v1",
            kind: "Service",
            metadata: { name: "pull-secret-service" },
            container: {
                image: "meshagent/example",
                pull_secret: { id: "pull-secret-1" },
            },
        };

        expect(service.container?.pull_secret).to.deep.equal({ id: "pull-secret-1" });

        const client = new Meshagent({ baseUrl: "http://example.test", token: "test-token" });
        const invalidService = {
            version: "v1",
            kind: "Service",
            metadata: { name: "pull-secret-service" },
            container: {
                image: "meshagent/example",
                pull_secret: { id: "pull-secret-1", name: "pull-secret-name" },
            },
        } as unknown as ServiceSpec;

        try {
            await client.createService("project-1", invalidService);
            throw new Error("expected createService to reject");
        } catch (error) {
            expect((error as Error).message).to.equal("unsupported SecretValue fields: name");
        }
    });

    it("rejects legacy string run_as at the client boundary", async () => {
        const client = new Meshagent({ baseUrl: "http://example.test", token: "test-token" });
        const service = {
            version: "v1",
            kind: "Service",
            metadata: { name: "legacy-run-as-service" },
            container: {
                image: "meshagent/example",
                run_as: "agent@example.com",
            },
        } as unknown as ServiceSpec;

        try {
            await client.createService("project-1", service);
            throw new Error("expected createService to reject");
        } catch (error) {
            expect((error as Error).message).to.equal("container.run_as must be an object with an email field");
        }
    });

    it("defaults and normalizes container run_as when saving services", async () => {
        const originalFetch = globalThis.fetch;
        let savedServiceJson: Record<string, unknown> | undefined;
        const service: ServiceSpec = {
            version: "v1",
            kind: "Service",
            metadata: { name: "secret-service" },
            container: {
                image: "meshagent/example",
                run_as: { email: " Agent@Example.com ", scopes: ["secrets:proxy", "llm_proxy", "llm_proxy", ""] },
                environment: [{ name: "TOKEN", secret: { id: "secret-1" } }],
            },
        };

        globalThis.fetch = (async (url, init) => {
            if (typeof url !== "string") {
                throw new Error("expected string url");
            }
            if (url.endsWith("/accounts/projects/project-1/services") && init?.method === "POST") {
                savedServiceJson = JSON.parse(String(init.body)) as Record<string, unknown>;
                return jsonResponse({ id: "svc-1" });
            }
            throw new Error(`unexpected fetch: ${init?.method ?? "GET"} ${url}`);
        }) as typeof fetch;

        try {
            const client = new Meshagent({ baseUrl: "http://example.test", token: "test-token" });
            await client.createService("project-1", service);
        } finally {
            globalThis.fetch = originalFetch;
        }

        expect(savedServiceJson?.container).to.deep.equal({
            image: "meshagent/example",
            run_as: { email: "agent@example.com", scopes: ["secrets:proxy", "llm_proxy"] },
            environment: [{ name: "TOKEN", secret: { id: "secret-1" } }],
        });
    });

    it("defaults container run_as scopes when omitted", async () => {
        const originalFetch = globalThis.fetch;
        let savedServiceJson: Record<string, unknown> | undefined;
        const service: ServiceSpec = {
            version: "v1",
            kind: "Service",
            metadata: { name: "secret-service" },
            container: {
                image: "meshagent/example",
                run_as: { email: "agent@example.com" },
                environment: [{ name: "TOKEN", secret: { id: "secret-1" } }],
            },
        };

        globalThis.fetch = (async (url, init) => {
            if (typeof url !== "string") {
                throw new Error("expected string url");
            }
            if (url.endsWith("/accounts/projects/project-1/services") && init?.method === "POST") {
                savedServiceJson = JSON.parse(String(init.body)) as Record<string, unknown>;
                return jsonResponse({ id: "svc-1" });
            }
            throw new Error(`unexpected fetch: ${init?.method ?? "GET"} ${url}`);
        }) as typeof fetch;

        try {
            const client = new Meshagent({ baseUrl: "http://example.test", token: "test-token" });
            await client.createService("project-1", service);
        } finally {
            globalThis.fetch = originalFetch;
        }

        expect(savedServiceJson?.container).to.deep.equal({
            image: "meshagent/example",
            run_as: { email: "agent@example.com", scopes: ["secrets:proxy"] },
            environment: [{ name: "TOKEN", secret: { id: "secret-1" } }],
        });
    });

    it("round trips agent channels through service save and load", async () => {
        const originalFetch = globalThis.fetch;
        let savedServiceJson: Record<string, unknown> | undefined;

        const service: ServiceSpec = {
            version: "v1",
            kind: "Service",
            metadata: { name: "channel-service" },
            container: { image: "meshagent/example" },
            agents: [
                {
                    name: "agent-1",
                    description: "Handles requests",
                    annotations: { role: "support" },
                    email: {
                        address: "assistant@example.com",
                        public: true,
                    },
                    heartbeat: {
                        queue: "assistant-scheduled-tasks",
                        thread_id: "/agents/assistant/threads/heartbeats/{YYYY}/{MM}/{DD}/{HH}/{mm}/heartbeat.thread",
                        prompt: [
                            {
                                type: "file",
                                url: "room:///agents/assistant/heartbeat.md",
                            },
                            {
                                type: "text",
                                text: "Review the latest support queue.",
                            },
                        ],
                        minutes: 60,
                    },
                    channels: {
                        email: [
                            {
                                address: "support@example.com",
                                private: false,
                                annotations: { label: "inbox" },
                            },
                        ],
                        messaging: [
                            {
                                protocol: "meshagent.agent-message.v1",
                                prompts: [
                                    {
                                        name: "welcome",
                                        prompt: "Hello there",
                                    },
                                ],
                            },
                        ],
                        queue: [
                            {
                                queue: "jobs",
                                threading_mode: "default-new",
                                message_schema: {
                                    type: "object",
                                    properties: {
                                        task: { type: "string" },
                                    },
                                },
                            },
                        ],
                        toolkit: [
                            { name: "helper-tools" },
                        ],
                    },
                },
            ],
        };

        globalThis.fetch = (async (url, init) => {
            if (typeof url !== "string") {
                throw new Error("expected string url");
            }

            if (url.endsWith("/accounts/projects/project-1/services") && init?.method === "POST") {
                savedServiceJson = JSON.parse(String(init.body)) as Record<string, unknown>;
                return jsonResponse({ id: "svc-1" });
            }

            if (url.endsWith("/accounts/projects/project-1/services/svc-1")) {
                return jsonResponse({
                    ...savedServiceJson,
                    id: "svc-1",
                });
            }

            throw new Error(`unexpected fetch: ${init?.method ?? "GET"} ${url}`);
        }) as typeof fetch;

        try {
            const client = new Meshagent({ baseUrl: "http://example.test", token: "test-token" });

            const serviceId = await client.createService("project-1", service);
            const loaded = await client.getService("project-1", serviceId);

            expect(savedServiceJson).to.deep.equal({
                version: "v1",
                kind: "Service",
                enabled: true,
                metadata: { name: "channel-service" },
                container: { image: "meshagent/example" },
                agents: [
                    {
                        name: "agent-1",
                        description: "Handles requests",
                        annotations: { role: "support" },
                        email: {
                            address: "assistant@example.com",
                            public: true,
                        },
                        heartbeat: {
                            queue: "assistant-scheduled-tasks",
                            thread_id: "/agents/assistant/threads/heartbeats/{YYYY}/{MM}/{DD}/{HH}/{mm}/heartbeat.thread",
                            prompt: [
                                {
                                    type: "file",
                                    url: "room:///agents/assistant/heartbeat.md",
                                },
                                {
                                    type: "text",
                                    text: "Review the latest support queue.",
                                },
                            ],
                            minutes: 60,
                        },
                        channels: {
                            email: [
                                {
                                    address: "support@example.com",
                                    private: false,
                                    annotations: { label: "inbox" },
                                },
                            ],
                            messaging: [
                                {
                                    protocol: "meshagent.agent-message.v1",
                                    prompts: [
                                        {
                                            name: "welcome",
                                            prompt: "Hello there",
                                        },
                                    ],
                                },
                            ],
                            queue: [
                                {
                                    queue: "jobs",
                                    threading_mode: "default-new",
                                    message_schema: {
                                        type: "object",
                                        properties: {
                                            task: { type: "string" },
                                        },
                                    },
                                },
                            ],
                            toolkit: [
                                { name: "helper-tools" },
                            ],
                        },
                    },
                ],
            });
            expect(loaded.agents?.[0]?.email?.address).to.equal("assistant@example.com");
            expect(loaded.agents?.[0]?.email?.public).to.equal(true);
            expect(loaded.agents?.[0]?.heartbeat?.queue).to.equal("assistant-scheduled-tasks");
            expect(loaded.agents?.[0]?.heartbeat?.thread_id).to.equal(
                "/agents/assistant/threads/heartbeats/{YYYY}/{MM}/{DD}/{HH}/{mm}/heartbeat.thread",
            );
            expect(loaded.agents?.[0]?.heartbeat?.minutes).to.equal(60);
            expect(loaded.agents?.[0]?.heartbeat?.prompt?.[0]).to.deep.equal({
                type: "file",
                url: "room:///agents/assistant/heartbeat.md",
            });
            expect(loaded.agents?.[0]?.heartbeat?.prompt?.[1]).to.deep.equal({
                type: "text",
                text: "Review the latest support queue.",
            });
            expect(loaded.agents?.[0]?.channels?.email?.[0]?.address).to.equal("support@example.com");
            expect(loaded.agents?.[0]?.channels?.messaging?.[0]?.protocol).to.equal("meshagent.agent-message.v1");
            expect(loaded.agents?.[0]?.channels?.messaging?.[0]?.prompts?.[0]?.name).to.equal("welcome");
            expect(loaded.agents?.[0]?.channels?.messaging?.[0]?.prompts?.[0]?.description).to.equal(undefined);
            expect(loaded.agents?.[0]?.channels?.queue?.[0]?.threading_mode).to.equal("default-new");
            expect(loaded.agents?.[0]?.channels?.queue?.[0]?.message_schema).to.deep.equal({
                type: "object",
                properties: {
                    task: { type: "string" },
                },
            });
            expect(loaded.agents?.[0]?.channels?.toolkit?.[0]?.name).to.equal("helper-tools");
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it("service template toServiceSpec fills and preserves agent channels", () => {
        const template = ServiceTemplateSpec.fromJson({
            version: "v1",
            kind: "ServiceTemplate",
            metadata: { name: "channel-template" },
            agents: [
                {
                    name: "helper-{role}",
                    description: "Handles {role}",
                    annotations: { role: "{role}" },
                    email: { address: "assistant+{role}@example.com" },
                    heartbeat: {
                        queue: "assistant-scheduled-tasks-{role}",
                        thread_id: "/agents/{role}/heartbeat.thread",
                        prompt: [
                            { type: "file", url: "room:///agents/{role}/heartbeat.md" },
                            { type: "text", text: "Review the {role} queue" },
                        ],
                        minutes: 60,
                    },
                    channels: {
                        email: [
                            {
                                address: "support+{role}@example.com",
                                annotations: { label: "{role}-inbox" },
                            },
                        ],
                        messaging: [
                            {
                                prompts: [
                                    { name: "summary-{role}", prompt: "Summarize the {role} request" },
                                ],
                            },
                        ],
                        queue: [
                            {
                                queue: "jobs-{role}",
                                threading_mode: "default-new",
                                message_schema: { type: "object", description: "Schema for {role}" },
                            },
                        ],
                        toolkit: [
                            { name: "docs-{role}" },
                        ],
                    },
                },
            ],
            container: { image: "meshagent/example" },
        });

        const service = template.toServiceSpec({ values: { role: "ops" } });
        const agent = service.agents?.[0];

        expect(agent?.name).to.equal("helper-ops");
        expect(agent?.description).to.equal("Handles ops");
        expect(agent?.annotations?.role).to.equal("ops");
        expect(agent?.email?.address).to.equal("assistant+ops@example.com");
        expect(agent?.email?.public).to.equal(false);
        expect(agent?.heartbeat?.queue).to.equal("assistant-scheduled-tasks-ops");
        expect(agent?.heartbeat?.thread_id).to.equal("/agents/ops/heartbeat.thread");
        expect(agent?.heartbeat?.minutes).to.equal(60);
        expect(agent?.heartbeat?.prompt?.[0]).to.deep.equal({
            type: "file",
            url: "room:///agents/ops/heartbeat.md",
        });
        expect(agent?.heartbeat?.prompt?.[1]).to.deep.equal({
            type: "text",
            text: "Review the ops queue",
        });
        expect(agent?.channels?.email?.[0]?.address).to.equal("support+ops@example.com");
        expect(agent?.channels?.email?.[0]?.annotations?.label).to.equal("ops-inbox");
        expect(agent?.channels?.messaging?.[0]?.protocol).to.equal("meshagent.agent-message.v1");
        expect(agent?.channels?.messaging?.[0]?.prompts?.[0]?.name).to.equal("summary-ops");
        expect(agent?.channels?.messaging?.[0]?.prompts?.[0]?.description).to.equal(undefined);
        expect(agent?.channels?.messaging?.[0]?.prompts?.[0]?.prompt).to.equal("Summarize the ops request");
        expect(agent?.channels?.queue?.[0]?.queue).to.equal("jobs-ops");
        expect(agent?.channels?.queue?.[0]?.threading_mode).to.equal("default-new");
        expect(agent?.channels?.queue?.[0]?.message_schema).to.deep.equal({
            type: "object",
            description: "Schema for ops",
        });
        expect(agent?.channels?.toolkit?.[0]?.name).to.equal("docs-ops");
    });

    it("service template storage preserves files and config mounts", () => {
        const template = ServiceTemplateSpec.fromJson({
            version: "v1",
            kind: "ServiceTemplate",
            metadata: { name: "storage-template" },
            container: {
                image: "meshagent/example",
                storage: {
                    files: [
                        { path: "/rules/assistant.txt", text: "Follow the rules." },
                    ],
                    configs: [{}],
                },
            },
        });

        const service = template.toServiceSpec();

        expect(service.container?.storage?.files).to.have.length(1);
        expect(service.container?.storage?.files?.[0]).to.deep.equal({
            path: "/rules/assistant.txt",
            read_only: true,
            text: "Follow the rules.",
        });
        expect(service.container?.storage?.configs).to.deep.equal([
            { path: "/var/run/meshagent" },
        ]);
    });

    it("service spec storage preserves config mount defaults from dynamic maps", async () => {
        const originalFetch = globalThis.fetch;

        globalThis.fetch = (async (url) => {
            expect(url).to.equal("http://example.test/accounts/projects/project-1/services/svc-1");
            return jsonResponse({
                version: "v1",
                kind: "Service",
                metadata: { name: "storage-service" },
                container: {
                    image: "meshagent/example",
                    storage: {
                        configs: [{}],
                    },
                },
            });
        }) as typeof fetch;

        try {
            const client = new Meshagent({ baseUrl: "http://example.test", token: "test-token" });
            const service = await client.getService("project-1", "svc-1");

            expect(service.enabled).to.equal(true);
            expect(service.container?.storage?.configs).to.deep.equal([
                { path: "/var/run/meshagent" },
            ]);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });
});
