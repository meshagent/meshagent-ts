import assert from "node:assert/strict";
import { Meshagent, type MailSendRequest } from "../index.js";

describe("Mailbox client", () => {
    it("uses the configured credential on every send from the selected mailbox", async () => {
        let token = "initial";
        const credentials: (string | null)[] = [];
        const request: MailSendRequest = {
            personalizations: [{ to: [{ email: "recipient@example.test" }] }],
            content: [{ type: "text/plain", value: "Ready" }],
        };
        const meshagent = new Meshagent({
            baseUrl: "https://example.test",
            tokenProvider: () => token,
            fetch: async (url, init) => {
                assert.equal(url, "https://example.test/accounts/projects/project-1/mailboxes/alerts%2Breport%40example.test/send");
                assert.equal(init?.method, "POST");
                assert.deepEqual(JSON.parse(String(init?.body)), request);
                credentials.push(new Headers(init?.headers).get("Authorization"));
                return Response.json({
                    submission_id: "submission",
                    messages: [{ message_id: "message", accepted_recipients: 1, rejected_recipients: 0 }],
                }, { status: 202 });
            },
        });
        const mailbox = meshagent.mailbox({ address: "alerts+report@example.test", projectId: "project-1" });

        const receipt = await mailbox.send(request);
        token = "refreshed";
        await mailbox.send(request);

        assert.equal(receipt.submission_id, "submission");
        assert.equal(receipt.messages[0].accepted_recipients, 1);
        assert.deepEqual(credentials, ["Bearer initial", "Bearer refreshed"]);
    });

    it("reads delivery status and provider events on the selected mailbox", async () => {
        const delivery = { id: "recipient/1", status: "delivered", smtp_code: 250 };
        const meshagent = new Meshagent({
            baseUrl: "https://example.test",
            token: "mailbox-reader",
            fetch: async (resource, init) => {
                assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer mailbox-reader");
                assert.equal(init?.method, "GET");
                const url = new URL(String(resource));
                const root = "/accounts/projects/p/mailboxes/alerts%2Breport%40example.test/deliveries";
                switch (url.pathname) {
                    case root:
                        assert.equal(url.searchParams.get("offset"), "10");
                        assert.equal(url.searchParams.get("message_id"), "<report@example.test>");
                        return Response.json({ deliveries: [delivery], total: 1 });
                    case root + "/recipient%2F1":
                        return Response.json({ delivery });
                    case root + "/recipient%2F1/events":
                        assert.equal(url.searchParams.get("count"), "2");
                        return Response.json({ events: [{ id: "provider-event", event_type: "delivered" }], total: 1 });
                    default:
                        throw new Error(`Unexpected delivery request ${url}`);
                }
            },
        });
        const mailbox = meshagent.mailbox({ address: "alerts+report@example.test", projectId: "p" });
        const page = await mailbox.listDeliveries({ offset: 10, messageId: "<report@example.test>" });
        assert.equal(page.deliveries[0].smtp_code, 250);
        assert.equal((await mailbox.getDelivery("recipient/1")).status, "delivered");
        assert.equal((await mailbox.listDeliveryEvents("recipient/1", { count: 2 })).events[0].event_type, "delivered");
    });
});
