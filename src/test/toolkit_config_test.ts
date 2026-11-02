import { expect } from "chai";

import {
    Connector,
    MCPHeader,
    MCPServer,
    mcpConnectorsFromRoomServices,
    ServiceSpec,
} from "../index.js";

describe("toolkit config", () => {
    describe("Connector.buildConnectorRef", () => {
        it("coerces legacy header maps into strict header entries", () => {
            const server = MCPServer.fromJson({
                server_label: "custom",
                headers: { "Meshagent-OAuth-Client-Secret-Id": "secret-123" },
            });

            expect(server.headers?.map((header) => header.toJson())).to.deep.equal([
                { name: "Meshagent-OAuth-Client-Secret-Id", value: "secret-123" },
            ]);
            expect(server.toJson().headers).to.deep.equal([
                { name: "Meshagent-OAuth-Client-Secret-Id", value: "secret-123" },
            ]);
        });

        it("returns null for public MCP server with only server_url", () => {
            const server = new MCPServer({
                serverLabel: "deepwiki",
                serverUrl: "https://mcp.deepwiki.com/mcp",
            });

            expect(Connector.buildConnectorRef({ server })).to.equal(null);
        });

        it("builds ref when OAuth config is provided with server_url", () => {
            const server = new MCPServer({
                serverLabel: "mcp",
                serverUrl: "https://mcp.notion.com/mcp",
            });

            const connectorRef = Connector.buildConnectorRef({
                server,
                oauth: {
                    client_id: "client-id",
                    authorization_endpoint: "https://auth.example.com/authorize",
                    token_endpoint: "https://auth.example.com/token",
                },
            });

            expect(connectorRef).to.deep.equal({
                openaiConnectorId: null,
                serverUrl: "https://mcp.notion.com/mcp",
                clientSecretId: null,
            });
        });

        it("builds ref when openai connector id is provided", () => {
            const server = new MCPServer({
                serverLabel: "dropbox",
                openaiConnectorId: "connector_dropbox",
            });

            expect(Connector.buildConnectorRef({ server })?.openaiConnectorId).to.equal("connector_dropbox");
        });

        it("builds ref when custom OAuth secret header is present", () => {
            const server = new MCPServer({
                serverLabel: "custom",
                serverUrl: "https://mcp.example.com",
                headers: [new MCPHeader({ name: "Meshagent-OAuth-Client-Secret-Id", value: "secret-123" })],
            });

            const connectorRef = Connector.buildConnectorRef({ server });

            expect(connectorRef?.clientSecretId).to.equal("secret-123");
            expect(connectorRef?.serverUrl).to.equal("https://mcp.example.com");
        });
    });

    describe("mcpConnectorsFromRoomServices", () => {
        it("builds MCP connectors from matching room services", () => {
            const services: ServiceSpec[] = [
                {
                    version: "v1",
                    kind: "Service",
                    metadata: { name: "local-mcp" },
                    ports: [
                        {
                            num: 8080,
                            endpoints: [
                                {
                                    path: "/mcp",
                                    mcp: {
                                        label: "Local MCP",
                                        require_approval: "always",
                                        headers: { Authorization: "Bearer token" },
                                        openai_connector_id: "connector_local",
                                    },
                                },
                            ],
                        },
                    ],
                },
                {
                    version: "v1",
                    kind: "Service",
                    metadata: {
                        name: "external-mcp",
                        annotations: { "meshagent.agent.filter": "chatbot" },
                    },
                    external: { url: "mcp.example.com/root" },
                    ports: [
                        {
                            num: 443,
                            endpoints: [
                                {
                                    path: "remote",
                                    mcp: {
                                        label: "External MCP",
                                        openai_connector_id: "connector_external",
                                    },
                                },
                            ],
                        },
                    ],
                },
                {
                    version: "v1",
                    kind: "Service",
                    metadata: {
                        name: "filtered-out",
                        annotations: { "meshagent.agent.filter": "other-agent" },
                    },
                    ports: [
                        {
                            num: 9090,
                            endpoints: [
                                {
                                    path: "/ignored",
                                    mcp: { label: "Ignored MCP" },
                                },
                            ],
                        },
                    ],
                },
            ];

            const connectors = mcpConnectorsFromRoomServices({ services, agentName: "chatbot" });

            expect(connectors.map((connector) => connector.name)).to.deep.equal(["Local MCP", "External MCP"]);
            expect(connectors[0].server.serverUrl).to.equal("http://localhost:8080/mcp");
            expect(connectors[0].server.requireApproval).to.equal("always");
            expect(connectors[0].server.openaiConnectorId).to.equal("connector_local");
            expect(connectors[0].server.headers?.map((header) => header.toJson())).to.deep.equal([
                { name: "Authorization", value: "Bearer token" },
            ]);
            expect(connectors[1].server.serverUrl).to.equal("https://mcp.example.com:443/root/remote");
        });

        it("routes proxy-backed MCP endpoints through proxy-request", () => {
            const services: ServiceSpec[] = [
                {
                    version: "v1",
                    kind: "Service",
                    metadata: { name: "external-mcp" },
                    external: { url: "https://mcp.example.com" },
                    ports: [
                        {
                            num: 443,
                            endpoints: [
                                {
                                    path: "/mcp",
                                    mcp: {
                                        label: "Proxy MCP",
                                        use_proxy_secret: "secret-123",
                                        oauth: {
                                            client_id: "client-id",
                                            authorization_endpoint: "https://auth.example.com/authorize",
                                            token_endpoint: "https://auth.example.com/token",
                                        },
                                    },
                                },
                            ],
                        },
                    ],
                },
            ];

            const connectors = mcpConnectorsFromRoomServices({
                services,
                meshagentProxyConfig: {
                    apiUrl: "https://api.meshagent.test/",
                    apiKey: "ma-test-key",
                    user: "user@example.com",
                },
            });

            const connector = connectors[0];
            const proxyUrl = new URL(connector.server.serverUrl ?? "");
            expect(proxyUrl.origin + proxyUrl.pathname).to.equal("https://api.meshagent.test/proxy-request");
            expect(proxyUrl.searchParams.get("url")).to.equal("https://mcp.example.com:443/mcp");
            expect(proxyUrl.searchParams.get("secret-id")).to.equal("secret-123");
            expect(proxyUrl.searchParams.get("user")).to.equal("user@example.com");
            expect(connector.server.headers?.map((header) => header.toJson())).to.deep.equal([
                { name: "Authorization", value: "Bearer ma-test-key" },
            ]);
            expect(connector.oauth).to.equal(undefined);
        });
    });
});


describe("MCP proxy credential boundary", () => {
    const config = { apiUrl: "https://api.meshagent.test/", apiKey: "account-bearer" };
    function service(secret: string | null | undefined, url = "https://external.example", oauth = false): ServiceSpec {
        return {
            version: "v1", kind: "Service", metadata: { name: "external" }, external: { url },
            ports: [{ num: 443, endpoints: [{ path: "/mcp", mcp: {
                label: "External", use_proxy_secret: secret,
                headers: { "X-Custom": "explicit-header" },
                ...(oauth ? { oauth: { client_id: "client", authorization_endpoint: "https://auth.example/authorize", token_endpoint: "https://auth.example/token" } } : {}),
            } }] }],
        };
    }
    for (const secret of [undefined, null, "", " ", "\t\r\n", "\u00a0"]) {
        for (const proxy of [undefined, config]) {
            it(`blank secret ${JSON.stringify(secret)} never serializes account bearer (config ${proxy != null})`, () => {
                const connector = mcpConnectorsFromRoomServices({ services: [service(secret, undefined, true)], meshagentProxyConfig: proxy })[0];
                expect(connector.server.serverUrl).to.equal("https://external.example:443/mcp");
                expect(connector.server.toJson().headers).to.deep.equal([{ name: "X-Custom", value: "explicit-header" }]);
                expect(JSON.stringify(connector.server.toJson())).not.to.contain("account-bearer");
                expect(connector.oauth?.client_id).to.equal("client");
            });
        }
    }
    it("couples padded valid secret proxy URL and bearer", () => {
        const connector = mcpConnectorsFromRoomServices({ services: [service("  secret-123  ", undefined, true)], meshagentProxyConfig: config })[0];
        const url = new URL(connector.server.serverUrl!);
        expect(url.origin + url.pathname).to.equal("https://api.meshagent.test/proxy-request");
        expect(url.searchParams.get("secret-id")).to.equal("secret-123");
        expect(connector.server.toJson().headers).to.deep.equal([
            { name: "X-Custom", value: "explicit-header" }, { name: "Authorization", value: "Bearer account-bearer" },
        ]);
        expect(connector.oauth).to.equal(undefined);
    });
    it("does not inject a bearer or suppress OAuth without a resolved URL or proxy config", () => {
        for (const [url, proxy] of [["", config], ["https://external.example", undefined]] as const) {
            const connector = mcpConnectorsFromRoomServices({ services: [service("secret", url, true)], meshagentProxyConfig: proxy })[0];
            expect(JSON.stringify(connector.server.toJson())).not.to.contain("account-bearer");
            expect(connector.oauth?.client_id).to.equal("client");
        }
    });
    it("rejects incomplete proxy credentials", () => {
        for (const invalid of [{ apiUrl: "", apiKey: "account-bearer" }, { apiUrl: "https://api.meshagent.test", apiKey: " " }]) {
            expect(() => mcpConnectorsFromRoomServices({ services: [service("secret")], meshagentProxyConfig: invalid })).to.throw("requires apiUrl and apiKey");
        }
    });
});
