import assert from "node:assert/strict";
import { Table, tableFromArrays, tableToIPC } from "apache-arrow";
import { Meshagent, RoomClient, RoomServerException, WebSocketClientProtocol } from "../index.js";

const scope = { projectId: "project", roomName: "room" };
const root = "https://api.example/projects/project/rooms/room";
const arrow = "application/vnd.apache.arrow.stream";

describe("HTTP room data clients", () => {
  it("scopes collections like Files and uses the configured bearer unless overridden", async () => {
    const calls: Array<[string, string | null]> = [];
    const meshagent = new Meshagent({
      baseUrl: "https://api.example",
      tokenProvider: () => "oauth",
      fetch: async (input, init) => {
        calls.push([String(input), new Headers(init?.headers).get("Authorization")]);
        return Response.json(String(input).includes("/datasets?") ? { tables: ["messages"] } : { databases: ["db"] });
      },
    });
    assert.deepEqual(await meshagent.datasets.forRoom(scope).listTables({ namespace: ["team", "reports"] }), ["messages"]);
    assert.deepEqual(await meshagent.sqlite.forRoom({ ...scope, participantToken: "participant" }).listDatabases(), ["db"]);
    assert.deepEqual(calls, [
      [root + "/datasets?namespace=team&namespace=reports", "Bearer oauth"],
      [root + "/sqlite", "Bearer participant"],
    ]);
  });

  for (const collection of ["datasets", "sqlite"] as const) {
    it(`yields a ${collection} Arrow batch before the HTTP response ends`, async () => {
      const a = tableFromArrays({ value: [1] });
      const b = tableFromArrays({ value: [2] });
      const prefix = tableToIPC(a, "stream").slice(0, -8);
      const all = tableToIPC(new Table(a.schema, [...a.batches, ...b.batches]), "stream");
      assert.deepEqual(all.slice(0, prefix.length), prefix);
      let output!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({ start(controller) { output = controller; } });
      output.enqueue(prefix);
      const meshagent = new Meshagent({
        baseUrl: "https://api.example",
        fetch: async (input, init) => {
          const path = collection === "datasets" ? "/datasets?namespace=team&action=query" : "/sqlite/db/query?namespace=team";
          assert.equal(String(input), root + path);
          assert.equal(init?.method, "POST");
          assert.equal(JSON.parse(String(init?.body)).query, "SELECT value FROM messages");
          return new Response(stream, { headers: { "Content-Type": arrow } });
        },
      });
      const options = { query: "SELECT value FROM messages", namespace: ["team"] };
      const rows = (collection === "datasets"
        ? meshagent.datasets.forRoom(scope).sqlStream(options)
        : meshagent.sqlite.forRoom(scope).sqlStream({ ...options, database: "db" }))[Symbol.asyncIterator]();
      try {
        assert.equal((await rows.next()).value.getChild("value")!.get(0), 1);
        output.enqueue(all.slice(prefix.length));
        output.close();
        assert.equal((await rows.next()).value.getChild("value")!.get(0), 2);
        assert.equal((await rows.next()).done, true);
      } finally {
        await rows.return?.();
      }
    });
  }

  it("keeps the server's prepared query identity and permission errors", async () => {
    const table = tableFromArrays({ value: [7] });
    const ipc = new Uint8Array(tableToIPC(table, "stream"));
    const calls: string[] = [];
    const meshagent = new Meshagent({
      baseUrl: "https://api.example",
      fetch: async (input, init) => {
        const url = new URL(String(input));
        calls.push(`${init?.method} ${url.pathname}${url.search}`);
        const action = url.searchParams.get("action");
        if (action === "open-query") {
          return new Response(ipc, { headers: { "Content-Type": arrow, "meshagent-query-id": "prepared" } });
        }
        if (action === "read-query") return new Response(ipc, { headers: { "Content-Type": arrow } });
        if (action === "close-query") return new Response(null, { status: 204 });
        return Response.json({ error: { code: 25, message: "Denied" } }, { status: 403 });
      },
    });
    const sqlite = meshagent.sqlite.forRoom(scope);
    const prepared = await sqlite.openSqlQuery({ database: "db", query: "SELECT 7" });
    assert.equal(prepared.queryId, "prepared");
    const rows = [];
    for await (const table of sqlite.readSqlQuery(prepared)) rows.push(table.getChild("value")!.get(0));
    assert.deepEqual(rows, [7]);
    await sqlite.closeSqlQuery(prepared);
    await assert.rejects(sqlite.listDatabases(), (error: RoomServerException) => error.statusCode === 403 && error.code === 25);
    assert.deepEqual(calls, [
      "POST /projects/project/rooms/room/sqlite/db?action=open-query",
      "GET /projects/project/rooms/room/sqlite?action=read-query&query_id=prepared",
      "DELETE /projects/project/rooms/room/sqlite?action=close-query&query_id=prepared",
      "GET /projects/project/rooms/room/sqlite",
    ]);
  });

  it("streams an upload without waiting for the next Arrow chunk", async () => {
    let release!: () => void;
    const keepWriting = new Promise<void>(resolve => { release = resolve; });
    const data = tableFromArrays({ id: [1] });
    async function* batches() {
      yield data.slice(0, 0);
      yield data;
      await keepWriting;
      yield data;
    }
    const meshagent = new Meshagent({
      baseUrl: "https://api.example",
      fetch: async (input, init) => {
        assert.equal(String(input), root + "/datasets/messages");
        assert.equal(init?.method, "PUT");
        assert.match(new Headers(init?.headers).get("Content-Type") ?? "", /^multipart\/form-data; boundary=/);
        assert.ok(init?.body instanceof ReadableStream);
        const reader = init.body.getReader();
        let wire = "";
        let released = false;
        try {
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            wire += Buffer.from(part.value).toString("binary");
            if (!released && wire.includes('name="batch"')) {
              released = true;
              release();
            }
          }
        } finally {
          release();
          reader.releaseLock();
        }
        assert.match(wire, /"format":"arrow"/);
        assert.equal(wire.split('name="batch"').length - 1, 2);
        return new Response(null, { status: 204 });
      },
    });
    await meshagent.datasets.forRoom(scope).createTableFromArrowBatches({ name: "messages", batches: batches() });
  });

  it("reads multipart watch metadata across HTTP chunks and cancels after the caller stops", async () => {
    const data = JSON.stringify({ kind: "ready", phase: "initial", version: 3 });
    const first = `--events\r\nContent-Type: application/json\r\nContent-Length: ${data.length}\r\n\r\n${data}\r\n`;
    let cancelled = false;
    const stream = new ReadableStream({
      start(controller) {
        for (const byte of new TextEncoder().encode(first)) controller.enqueue(Uint8Array.of(byte));
      },
      cancel() { cancelled = true; },
    });
    const meshagent = new Meshagent({
      baseUrl: "https://api.example",
      fetch: async input => {
        assert.equal(String(input), root + "/datasets/messages/watch");
        return new Response(stream, { headers: { "Content-Type": "multipart/mixed; boundary=events" } });
      },
    });
    for await (const event of meshagent.datasets.forRoom(scope).watchTable({ table: "messages" })) {
      assert.equal(event.kind, "ready");
      assert.equal(event.version, 3);
      break;
    }
    assert.equal(cancelled, true);
  });
});

const parityTest = process.env.MESHAGENT_ROOM_DATA_TEST_ENDPOINT ? it : it.skip;
for (const transport of ["http", "protocol"] as const) {
  parityTest(`runs the same TypeScript operations against the room server over ${transport}`, async () => {
    const endpoint = new URL(process.env.MESHAGENT_ROOM_DATA_TEST_ENDPOINT!);
    assert.equal(endpoint.protocol, "http:");
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname));
    const token = process.env.MESHAGENT_ROOM_DATA_TEST_TOKEN!;
    const api = new Meshagent({ baseUrl: endpoint.href, token });
    const room = transport === "protocol" ? new RoomClient({
      protocolFactory: WebSocketClientProtocol.createFactory({
        url: new URL("/rooms/room", endpoint.href.replace(/^http:/, "ws:")).href, token,
      }),
    }) : undefined;
    if (room) await room.start();
    const datasets = room?.datasets ?? api.datasets.forRoom(scope);
    const sqlite = room?.sqlite ?? api.sqlite.forRoom(scope);
    const namespace = ["sdk-ts", transport];
    try {
      await datasets.createTableFromArrowTable({
        name: "events", namespace, table: tableFromArrays({ value: new BigInt64Array([1n, 2n]) }),
      });
      assert.deepEqual(await datasets.listTables({ namespace }), ["events"]);
      const rows = await datasets.sqlTable({ query: "SELECT value FROM events ORDER BY value", namespace });
      assert.deepEqual([...rows.getChild("value")!], [1n, 2n]);
      const db = sqlite.database("app", { namespace });
      await db.createDatabase();
      const results = await db.executeSqlBatch({ commands: [
        { query: "CREATE TABLE items (value INTEGER)" },
        { query: "INSERT INTO items VALUES (7)" },
        { query: "SELECT value FROM items" },
      ] });
      const result = results[2];
      if (result.kind !== "query") throw new Error("Expected a query handle");
      try {
        const values = [];
        for await (const batch of sqlite.readSqlQuery(result)) values.push(...batch.getChild("value")!);
        assert.deepEqual(values, [7n]);
      } finally {
        await sqlite.closeSqlQuery(result);
      }
    } finally {
      room?.dispose();
    }
  });
}
