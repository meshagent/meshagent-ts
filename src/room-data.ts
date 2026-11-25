import { RecordBatchReader, Table } from "apache-arrow";
import { v4 as uuid } from "uuid";
import type { InvokeInput } from "./room-client.js";
import { RoomServerException } from "./room-server-client.js";
import { BinaryContent, EmptyContent, JsonContent, type Content } from "./response.js";

const arrow = "application/vnd.apache.arrow.stream";
type Collection = "datasets" | "sqlite";
type Arguments = Record<string, unknown>;
type Send = (url: string, init: RequestInit, participantToken?: string) => Promise<Response>;
type WriteInput = { stream(): AsyncIterable<Content>; requestNext(): void; close(): void };

export interface RoomDataScope {
  projectId: string;
  roomName: string;
  participantToken?: string;
}

export class RoomDataClientFactory<T> {
  constructor(private readonly create: (scope: RoomDataScope) => T) {}

  forRoom(scope: RoomDataScope): T {
    return this.create(scope);
  }
}

type ResourceRoute = readonly [string, string, string];
const tableRoutes: Readonly<Record<string, ResourceRoute>> = {
  inspect: ["GET", "", "table"],
  drop_table: ["DELETE", "", "name"],
  rename_table: ["POST", "/rename", "name"],
  add_columns: ["PUT", "/columns", "table"],
  drop_columns: ["POST", "/drop-columns", "table"],
  update: ["PATCH", "/rows", "table"],
  delete: ["POST", "/delete-rows", "table"],
  count: ["POST", "/count", "table"],
};
const datasetRoutes: Readonly<Record<string, ResourceRoute>> = {
  ...tableRoutes,
  register_table: ["POST", "/register", "name"],
  import_storage: ["POST", "/import", "table"],
  export_storage: ["POST", "/export", "table"],
  list_versions: ["GET", "/versions", "table"],
  list_indexes: ["GET", "/indexes", "table"],
  create_index: ["POST", "/indexes", "table"],
  drop_index: ["DELETE", "/indexes", "table"],
  update_column_metadata: ["PATCH", "/columns", "table"],
  insert: ["POST", "/insert", "table"],
  merge: ["POST", "/merge", "table"],
  stats: ["POST", "/stats", "table"],
  optimize: ["POST", "/optimize", "table"],
  restore: ["POST", "/restore", "table"],
};
const databaseRoutes: Readonly<Record<string, ResourceRoute>> = {
  inspect_database: ["GET", "", "name"],
  create_database: ["PUT", "", "name"],
  drop_database: ["DELETE", "", "name"],
  get_database_settings: ["GET", "/settings", "name"],
  update_database_settings: ["PATCH", "/settings", "name"],
  flush_database: ["POST", "/flush", "name"],
  list_tables: ["GET", "/tables", "database"],
  execute_sql_statement: ["POST", "/execute", "database"],
  execute_sql_batch: ["POST", "/batch", "database"],
};
const datasetActions: Readonly<Record<string, readonly [string, string]>> = {
  list_branches: ["GET", "list-branches"],
  create_branch: ["POST", "create-branch"],
  delete_branch: ["DELETE", "delete-branch"],
  execute_sql_statement: ["POST", "execute-statement"],
  execute_sql: ["POST", "execute"],
  open_sql_query: ["POST", "open-query"],
};

function splitArguments(input: Arguments) {
  const { namespace, branch, version, ignore_missing, ...body } = input;
  const selectors = new URLSearchParams();
  if (Array.isArray(namespace)) {
    for (const part of namespace) selectors.append("namespace", String(part));
  }
  for (const [key, value] of Object.entries({ branch, version, ignore_missing })) {
    if (value != null) selectors.set(key, String(value));
  }
  return { body, selectors };
}

function takeSegment(body: Arguments, key: string): string {
  const value = body[key];
  delete body[key];
  if (typeof value !== "string" || value === "") {
    throw new RoomServerException(`Missing room data resource ${key}`);
  }
  return encodeURIComponent(value);
}

function jsonRecord(value: unknown): Arguments {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    throw new RoomServerException("Expected a JSON object from the room data API");
  }
  return value as Arguments;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function hasRoute(routes: object, tool: string): boolean {
  return Object.prototype.hasOwnProperty.call(routes, tool);
}

export class RoomDataHttpBackend {
  private readonly root: string;

  constructor(
    baseUrl: string,
    private readonly collection: Collection,
    private readonly scope: RoomDataScope,
    private readonly send: Send,
  ) {
    this.root = `${baseUrl.replace(/\/+$/, "")}/projects/${encodeURIComponent(scope.projectId)}/rooms/${encodeURIComponent(scope.roomName)}/${collection}`;
  }

  private async fetch(path: string, selectors: URLSearchParams, init: RequestInit): Promise<Response> {
    const query = selectors.toString();
    const response = await this.send(this.root + path + (query ? `?${query}` : ""), {
      ...init,
      redirect: "error",
    }, this.scope.participantToken);
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => undefined);
      const error = payload && typeof payload === "object" && "error" in payload ? payload.error : undefined;
      const detail = error && typeof error === "object" ? error as Arguments : {};
      throw new RoomServerException(
        typeof detail.message === "string" ? detail.message : response.statusText || "Room data request failed",
        typeof detail.code === "number" ? detail.code : undefined,
        { statusCode: response.status },
      );
    }
    return response;
  }

  async invokeContent({ tool, input }: { toolkit: string; tool: string; input?: InvokeInput }): Promise<Content> {
    const binary = input instanceof BinaryContent ? input : undefined;
    const args = binary?.headers ?? (input instanceof JsonContent ? input.json : input) ?? {};
    const { body, selectors } = splitArguments(args as Arguments);
    let method = "GET";
    let path = "";
    let raw: Uint8Array | undefined;
    if (tool === "close_sql_query" || tool === "cancel_sql_query") {
      method = tool === "close_sql_query" ? "DELETE" : "POST";
      selectors.set("action", tool === "close_sql_query" ? "close-query" : "cancel-query");
      selectors.set("query_id", String(body.query_id));
      delete body.query_id;
    } else if (this.collection === "datasets" && hasRoute(datasetActions, tool)) {
      const [verb, action] = datasetActions[tool];
      method = verb;
      selectors.set("action", action);
      if (binary?.data.length) body.params_arrow = bytesToBase64(binary.data);
    } else if (this.collection === "sqlite" && (tool === "open_sql_query" || tool === "execute_sql")) {
      method = "POST";
      path = "/" + takeSegment(body, "database");
      selectors.set("action", tool === "open_sql_query" ? "open-query" : "execute");
    } else if (!(this.collection === "datasets" && tool === "list_tables")
      && !(this.collection === "sqlite" && tool === "list_databases")) {
      const routes = this.collection === "datasets" ? datasetRoutes : tableRoutes;
      if (this.collection === "sqlite" && hasRoute(databaseRoutes, tool)) {
        const [verb, suffix, key] = databaseRoutes[tool];
        method = verb;
        path = "/" + takeSegment(body, key) + suffix;
      } else if (hasRoute(routes, tool)) {
        const [verb, suffix, key] = routes[tool];
        method = verb;
        if (this.collection === "sqlite") path = "/" + takeSegment(body, "database") + "/tables";
        path += "/" + takeSegment(body, key) + suffix;
        if (tool === "drop_index") path += "/" + takeSegment(body, "name");
        if (tool === "update_column_metadata") path += "/" + takeSegment(body, "column");
        if (tool === "add_columns") raw = binary?.data;
      } else {
        throw new RoomServerException(`${this.collection}.${tool} is unavailable over HTTP`);
      }
    }
    const response = await this.fetch(path, selectors,
      raw ? { method, headers: { "Content-Type": arrow }, body: new Uint8Array(raw) } :
      method === "GET" || method === "DELETE" ? { method } :
      { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (response.status === 204) return new EmptyContent();
    if (response.headers.get("content-type")?.split(";")[0] === arrow) {
      const queryId = response.headers.get("meshagent-query-id");
      return new BinaryContent({
        data: new Uint8Array(await response.arrayBuffer()),
        headers: queryId ? { kind: "query", query_id: queryId } : { kind: "schema", content_type: arrow },
      });
    }
    return new JsonContent({ json: jsonRecord(await response.json()) });
  }

  private tablePath(body: Arguments, key: string): string {
    const prefix = this.collection === "sqlite" ? "/" + takeSegment(body, "database") + "/tables" : "";
    return prefix + "/" + takeSegment(body, key);
  }

  async *streamArrow(operation: "sql" | "search" | "read_sql_query", input: Arguments, params?: Uint8Array): AsyncIterable<Table> {
    const { body, selectors } = splitArguments(input);
    delete body.kind;
    let path = "";
    let method = "POST";
    if (operation === "search") {
      path = this.tablePath(body, "table") + "/search";
    } else if (operation === "read_sql_query") {
      method = "GET";
      selectors.set("action", "read-query");
      selectors.set("query_id", String(body.query_id));
    } else if (this.collection === "sqlite") {
      path = "/" + takeSegment(body, "database") + "/query";
    } else {
      selectors.set("action", "query");
      if (params?.length) body.params_arrow = bytesToBase64(params);
    }
    const response = await this.fetch(path, selectors, method === "GET"
      ? { method, headers: { Accept: arrow } }
      : { method, headers: { Accept: arrow, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!response.body || response.headers.get("content-type")?.split(";")[0] !== arrow) {
      await response.body?.cancel();
      throw new RoomServerException("Expected an Arrow IPC response");
    }
    const reader = await RecordBatchReader.from(response.body);
    try {
      for await (const batch of reader) {
        if (this.collection === "datasets" && batch.numRows === 0) continue;
        yield new Table(batch.schema, [batch]);
      }
    } finally {
      await reader.cancel();
    }
  }

  async write(tool: string, input: WriteInput): Promise<void> {
    const source = input.stream()[Symbol.asyncIterator]();
    try {
      const first = (await source.next()).value;
      if (!(first instanceof BinaryContent || first instanceof JsonContent)) {
        throw new RoomServerException("Expected table upload options");
      }
      const { body, selectors } = splitArguments(first instanceof BinaryContent ? first.headers : first.json);
      const create = tool === "create_table";
      const path = this.tablePath(body, create ? "name" : "table") + (create ? "" : `/${tool}`);
      const options = { mode: body.mode, metadata: body.metadata, on: body.on, format: first instanceof BinaryContent ? "arrow" : "rows" };
      const encoder = new TextEncoder();
      async function* parts(): AsyncGenerator<[string, string, Uint8Array]> {
        yield ["options", "application/json", encoder.encode(JSON.stringify(options))];
        if (first instanceof BinaryContent && first.data.length) yield ["schema", arrow, first.data];
        while (true) {
          input.requestNext();
          const next = await source.next();
          if (next.done) return;
          if (next.value instanceof BinaryContent) yield ["batch", arrow, next.value.data];
          else if (next.value instanceof JsonContent) yield ["rows", "application/json", encoder.encode(JSON.stringify(next.value.json))];
          else throw new RoomServerException("Unexpected table upload data");
        }
      }
      const isNode = typeof process !== "undefined" && process.versions?.node !== undefined;
      const method = create ? "PUT" : "POST";
      if (isNode) {
        const boundary = uuid();
        async function* blocks() {
          for await (const [name, mime, data] of parts()) {
            yield encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\nContent-Type: ${mime}\r\n\r\n`);
            yield data;
            yield encoder.encode("\r\n");
          }
          yield encoder.encode(`--${boundary}--\r\n`);
        }
        const iterator = blocks();
        const stream = new ReadableStream<Uint8Array>({
          async pull(controller) {
            const next = await iterator.next();
            if (next.done) controller.close();
            else controller.enqueue(next.value);
          },
          cancel() {
            input.close();
            void iterator.return(undefined).catch(() => undefined);
          },
        });
        const request: RequestInit & { duplex: "half" } = {
          method, headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
          body: stream, duplex: "half",
        };
        await this.fetch(path, selectors, request);
      } else {
        const form = new FormData();
        for await (const [name, mime, data] of parts()) form.append(name, new Blob([new Uint8Array(data)], { type: mime }));
        await this.fetch(path, selectors, { method, body: form });
      }
    } finally {
      input.close();
    }
  }

  async *watch(input: Arguments): AsyncIterable<Content> {
    const { body, selectors } = splitArguments(input);
    const path = this.tablePath(body, "table") + "/watch";
    delete body.kind;
    const response = await this.fetch(path, selectors, {
      method: "POST", headers: { Accept: "multipart/mixed", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const contentType = response.headers.get("content-type") ?? "";
    const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
    if (!response.body || !contentType.toLowerCase().startsWith("multipart/mixed;") || !boundary) {
      await response.body?.cancel();
      throw new RoomServerException("Expected a multipart watch response");
    }
    const stream = new MultipartReader(response.body);
    const delimiter = "--" + (boundary[1] ?? boundary[2]);
    try {
      while (true) {
        const line = await stream.line();
        if (line === delimiter + "--") return;
        if (line !== delimiter) throw new RoomServerException("Invalid watch boundary");
        const headers = new Headers();
        for (let header = await stream.line(); header; header = await stream.line()) {
          const index = header.indexOf(":");
          if (index < 1) throw new RoomServerException("Invalid watch part header");
          headers.set(header.slice(0, index), header.slice(index + 1).trim());
        }
        const rawLength = headers.get("Content-Length");
        const length = rawLength === null ? NaN : Number(rawLength);
        if (!Number.isSafeInteger(length) || length < 0) throw new RoomServerException("Invalid watch part length");
        const data = await stream.bytes(length);
        if (await stream.line() !== "") throw new RoomServerException("Invalid watch part ending");
        const mime = headers.get("Content-Type");
        if (mime === arrow) {
          yield new BinaryContent({ data, headers: jsonRecord(JSON.parse(headers.get("meshagent-frame") ?? "null")) });
        } else if (mime === "application/json") {
          const json = jsonRecord(JSON.parse(new TextDecoder().decode(data)));
          if (json.kind === "error") {
            throw new RoomServerException(String(json.message), typeof json.code === "number" ? json.code : undefined);
          }
          yield new JsonContent({ json });
        } else {
          throw new RoomServerException("Unexpected watch part type");
        }
      }
    } finally {
      await stream.cancel();
    }
  }
}

class MultipartReader {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private pending: Uint8Array = new Uint8Array();
  private readonly decoder = new TextDecoder();

  constructor(body: ReadableStream<Uint8Array>) {
    this.reader = body.getReader();
  }

  private async fill() {
    while (this.pending.length === 0) {
      const next = await this.reader.read();
      if (next.done) throw new RoomServerException("Incomplete watch response");
      this.pending = next.value;
    }
  }

  async line(): Promise<string> {
    let line = "";
    while (true) {
      await this.fill();
      const index = this.pending.indexOf(10);
      const take = index < 0 ? this.pending.length : index;
      line += this.decoder.decode(this.pending.subarray(0, take), { stream: index < 0 });
      this.pending = this.pending.subarray(take + (index < 0 ? 0 : 1));
      if (line.length > 64 * 1024) throw new RoomServerException("Watch header is too large");
      if (index >= 0) {
        if (!line.endsWith("\r")) throw new RoomServerException("Invalid watch line ending");
        return line.slice(0, -1);
      }
    }
  }

  async bytes(length: number): Promise<Uint8Array> {
    const result = new Uint8Array(length);
    let offset = 0;
    while (offset < length) {
      await this.fill();
      const take = Math.min(length - offset, this.pending.length);
      result.set(this.pending.subarray(0, take), offset);
      this.pending = this.pending.subarray(take);
      offset += take;
    }
    return result;
  }

  async cancel(): Promise<void> {
    try { await this.reader.cancel(); }
    finally { this.reader.releaseLock(); }
  }
}
