import type { ClientRequest, IncomingMessage } from "http";
import WebSocket, { type MessageEvent } from "isomorphic-ws";

import { Completer } from "./completer.js";
import { encoder, mergeUint8Arrays, unpackMessage } from "./utils.js";

class ProtocolMessage {
  public readonly id: number;
  public readonly type: string;
  public readonly data: Uint8Array;
  public readonly sent: Completer<void>;

  constructor({ id, type, data }: { id: number; type: string; data: Uint8Array }) {
    this.id = id;
    this.type = type;
    this.data = data;
    this.sent = new Completer<void>();
  }
}

export enum ProtocolCloseKind {
  CLIENT = "client",
  SERVER = "server",
  ERROR = "error",
}

export class ProtocolReconnectUnsupportedException extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProtocolReconnectUnsupportedException";
  }
}

export class ProtocolCloseException extends Error {
  public readonly closeCode: number;
  public readonly reason?: string;

  constructor({ closeCode, reason }: { closeCode: number; reason?: string }) {
    super(reason == null || reason.trim().length === 0 ? `connection closed with status ${closeCode}` : reason);
    this.name = "ProtocolCloseException";
    this.closeCode = closeCode;
    this.reason = reason;
  }
}

export class ProtocolHandshakeException extends Error {
  public readonly statusCode: number;
  public readonly statusText?: string;
  public readonly errorCode?: string;

  constructor({ statusCode, statusText, errorCode }: { statusCode: number; statusText?: string; errorCode?: string }) {
    const normalizedStatusText = statusText?.trim();
    super(
      normalizedStatusText == null || normalizedStatusText.length === 0
        ? `websocket connect failed with status ${statusCode}`
        : `websocket connect failed with status ${statusCode}: ${normalizedStatusText}`,
    );
    this.name = "ProtocolHandshakeException";
    this.statusCode = statusCode;
    this.statusText = normalizedStatusText;
    this.errorCode = errorCode;
  }
}

function isNodeRuntime(): boolean {
  return typeof process !== "undefined" && process.release?.name === "node";
}

function resolveWebSocketUrl(url: string): URL {
  const baseUrl = (globalThis as { location?: { href: string } }).location?.href;
  const resolved = baseUrl == null ? new URL(url) : new URL(url, baseUrl);
  if (resolved.protocol === "https:") {
    resolved.protocol = "wss:";
  } else if (resolved.protocol === "http:") {
    resolved.protocol = "ws:";
  }
  return resolved;
}

export interface ProtocolChannel {
  start(
    onDataReceived: (data: Uint8Array) => void,
    params: {
      onDone?: () => void;
      onError?: (error: unknown) => void;
    },
  ): void;

  dispose(): void;
  sendData(data: Uint8Array): Promise<void>;
}

export class StreamProtocolChannel implements ProtocolChannel {
  public readonly input: ProtocolMessageStream<Uint8Array>;
  public readonly output: ProtocolMessageStream<Uint8Array>;
  public started = false;

  private _iterator: AsyncGenerator<Uint8Array, void, void> | null = null;

  constructor({
    input,
    output,
  }: {
    input: ProtocolMessageStream<Uint8Array>;
    output: ProtocolMessageStream<Uint8Array>;
  }) {
    this.input = input;
    this.output = output;
  }

  public start(
    onDataReceived: (data: Uint8Array) => void,
    { onDone, onError }: { onDone?: () => void; onError?: (error: unknown) => void },
  ): void {
    if (this.started) {
      throw new Error("Already started");
    }
    this.started = true;

    (async () => {
      this._iterator?.return(undefined);

      try {
        this._iterator = this.input.stream();
        for await (const message of this._iterator) {
          onDataReceived(message);
        }
        onDone?.();
      } catch (error) {
        onError?.(error);
      }
    })().catch((error: unknown) => {
      onError?.(error);
    });
  }

  public dispose(): void {
    this.started = false;
    this._iterator?.return(undefined);
    this._iterator = null;
    this.input.close();
  }

  public async sendData(data: Uint8Array): Promise<void> {
    this.output.add(data);
  }
}

export class WebSocketProtocolChannel implements ProtocolChannel {
  public readonly url: string;
  public jwt: string | null;
  private readonly tokenProvider?: () => string | undefined | Promise<string | undefined>;
  public webSocket: WebSocket | null = null;

  private _opened = new Completer<void>();
  private _finished = false;
  private _onDataReceived?: (data: Uint8Array) => void;
  private _doneHandler?: () => void;
  private _errorHandler?: (error: unknown) => void;
  private readonly _onUnexpectedResponse = (
    _request: ClientRequest,
    response: IncomingMessage,
  ): void => {
    const statusCode = response.statusCode;
    if (statusCode == null) {
      this._finish("error", new Error("websocket connect failed"));
      return;
    }
    this._finish(
      "error",
      new ProtocolHandshakeException({
        statusCode,
        statusText: response.statusMessage,
      }),
    );
  };

  constructor({ url, jwt, tokenProvider }: { url: string; jwt: string | null; tokenProvider?: () => string | undefined | Promise<string | undefined> }) {
    this.url = url;
    this.jwt = jwt;
    this.tokenProvider = tokenProvider;
  }

  public start(
    onDataReceived: (data: Uint8Array) => void,
    { onDone, onError }: { onDone?: () => void; onError?: (error: unknown) => void },
  ): void {
    this._opened = new Completer<void>();
    this._finished = false;
    this._onDataReceived = onDataReceived;
    this._doneHandler = onDone;
    this._errorHandler = onError;

    if (this.tokenProvider != null) {
      void this._startWithToken().catch((error: unknown) => this._finish("error", error));
    } else {
      this._connect();
    }
  }

  private async _startWithToken(): Promise<void> {
    this.jwt = null;
    this.jwt = (await this.tokenProvider!()) ?? null;
    if (!this._finished) this._connect();
  }

  private _connect(): void {
    const url = resolveWebSocketUrl(this.url);
    const socket = isNodeRuntime()
      ? new WebSocket(url.toString(), [], {
          headers: this.jwt == null ? undefined : { Authorization: `Bearer ${this.jwt}` },
          perMessageDeflate: true,
        })
      : new WebSocket(url.toString(), this.jwt == null ? [] : [`meshagent-room.${this.jwt}`]);
    this.webSocket = socket;
    if (isNodeRuntime()) {
      socket.on("unexpected-response", this._onUnexpectedResponse);
    }
    socket.addEventListener("open", this._onOpen);
    socket.addEventListener("message", this._onMessage);
    socket.addEventListener("close", this._onClose);
    socket.addEventListener("error", this._onError);
  }

  private _finish(kind: "done" | "error", error?: unknown): void {
    if (this._finished) {
      return;
    }
    this._finished = true;
    if (kind === "done") {
      this._doneHandler?.();
      return;
    }
    this._errorHandler?.(error);
  }

  private _onOpen = (): void => {
    if (!this._opened.completed) {
      this._opened.complete();
    }
  };

  private _onMessage = (event: MessageEvent): void => {
    const data = event.data;

    if (data instanceof Blob) {
      void data.arrayBuffer().then((buffer) => {
        this._onDataReceived?.(new Uint8Array(buffer));
      });
      return;
    }

    if (typeof data === "string") {
      this._onDataReceived?.(encoder.encode(data));
      return;
    }

    if (data instanceof ArrayBuffer) {
      this._onDataReceived?.(new Uint8Array(data));
      return;
    }

    if (data instanceof Uint8Array) {
      this._onDataReceived?.(data);
      return;
    }

    if (ArrayBuffer.isView(data)) {
      this._onDataReceived?.(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    }
  };

  private _onClose = (event: { code: number; reason: string | Buffer }): void => {
    if (event.code === 1000) {
      this._finish("done");
      return;
    }

    const reason = typeof event.reason === "string" ? event.reason : event.reason.toString();
    this._finish("error", new ProtocolCloseException({ closeCode: event.code, reason }));
  };

  private _onError = (event: unknown): void => {
    this._finish("error", event instanceof Error ? event : new Error("websocket error"));
  };

  public dispose(): void {
    this._finished = true;
    const socket = this.webSocket;
    this.webSocket = null;
    this._onDataReceived = undefined;
    if (socket == null) {
      return;
    }

    socket.removeEventListener("open", this._onOpen);
    socket.removeEventListener("message", this._onMessage);
    socket.removeEventListener("close", this._onClose);
    socket.removeEventListener("error", this._onError);
    if (isNodeRuntime()) {
      socket.off("unexpected-response", this._onUnexpectedResponse);
    }

    if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
      socket.close(1000);
    }
  }

  public async sendData(data: Uint8Array): Promise<void> {
    await this._opened.fut;
    const socket = this.webSocket;
    if (socket == null) {
      throw new Error("websocket is closed");
    }
    socket.send(data);
  }
}

export class ProtocolMessageStream<T> {
  private _messages: T[] = [];
  private _messageAdded = new Completer<void>();
  private _closed = false;

  public add(message: T): void {
    this._messages.push(message);
    if (!this._messageAdded.completed) {
      this._messageAdded.complete();
    }
  }

  public close(): void {
    this._closed = true;
    if (!this._messageAdded.completed) {
      this._messageAdded.complete();
    }
  }

  public async *stream(): AsyncGenerator<T, void, void> {
    while (!this._closed) {
      await this._messageAdded.fut;
      this._messageAdded = new Completer<void>();

      while (this._messages.length > 0 && !this._closed) {
        const message = this._messages.shift();
        if (message !== undefined) {
          yield message;
        }
      }
    }
  }
}

export type MessageHandler = (
  protocol: Protocol,
  messageId: number,
  type: string,
  data: Uint8Array,
) => Promise<void> | void;

export type ProtocolFactory = () => Protocol;

/** Per-peer receive budgets, including assembly and concurrent handlers.
 * Bytes count the UTF-8 message type and payload. */
export interface ProtocolReceiveLimits {
  maxMessageBytes: number;
  maxFragments: number;
  maxTypeBytes: number;
  maxPendingBytes: number;
  maxPendingMessages: number;
  assemblyTimeoutMs: number;
}

const defaultReceiveLimits: Readonly<ProtocolReceiveLimits> = Object.freeze({
  maxMessageBytes: 64 * 1024 * 1024,
  maxFragments: 65_536,
  maxTypeBytes: 1024,
  maxPendingBytes: 128 * 1024 * 1024,
  maxPendingMessages: 1024,
  assemblyTimeoutMs: 60_000,
});

export class Protocol<T extends ProtocolChannel = ProtocolChannel> {
  public readonly channel: T;
  public readonly handlers: Record<string, MessageHandler> = {};

  private _id = 0;
  private _send = new ProtocolMessageStream<ProtocolMessage>();
  private _done = new Completer<unknown>();

  private _sendError: unknown;
  private _sendLoop: Promise<void> | null = null;
  private _open = false;
  private _closed = false;
  private _closeKind: ProtocolCloseKind | null = null;
  private _closeReason: string | null = null;

  private _recvPacketId = 0;
  private _recvState = "ready";
  private _recvPacketTotal = 0;
  private _recvMessageId = -1;
  private _recvType = "";
  private _recvPackets: Uint8Array[] = [];

  private readonly _receiveLimits: Readonly<ProtocolReceiveLimits>;
  private _pendingReceiveBytes = 0;
  private _pendingReceiveMessages = 0;
  private _recvBytes = 0;
  private _recvPayloadBytes = 0;
  private _recvReserved = false;
  private _assemblyTimer: ReturnType<typeof setTimeout> | null = null;
  private _receiveErrorHandler?: (error: unknown) => void;

  constructor({ channel, receiveLimits = {} }: { channel: T; receiveLimits?: Partial<ProtocolReceiveLimits> }) {
    this.channel = channel;
    const limits = { ...defaultReceiveLimits, ...receiveLimits };
    for (const value of Object.values(limits)) {
      if (!Number.isSafeInteger(value) || value <= 0 || value > 0x7fffffff) {
        throw new RangeError("protocol receive limits must be positive 32-bit integers");
      }
    }
    this._receiveLimits = Object.freeze(limits);
  }

  public get url(): string | null {
    return null;
  }

  public get token(): string | null {
    return null;
  }

  public get isOpen(): boolean {
    return this._open;
  }

  public get isClosed(): boolean {
    return this._closed;
  }

  public get closeKind(): ProtocolCloseKind | null {
    return this._closeKind;
  }

  public get closeReason(): string | null {
    return this._closeReason;
  }

  public get done(): Promise<unknown> {
    return this._done.fut;
  }

  public async waitForClose(): Promise<void> {
    await this.done;
  }

  public static createFactory<
    TProtocol extends Protocol,
    TArgs extends unknown[],
  >(
    this: new (...args: TArgs) => TProtocol,
    ...args: TArgs
  ): ProtocolFactory {
    const ProtocolCtor = this;

    if ((ProtocolCtor as unknown) === (Protocol as unknown)) {
      let used = false;
      return () => {
        if (used) {
          throw new ProtocolReconnectUnsupportedException(
            "protocolFactory was not configured for reconnecting this protocol",
          );
        }
        used = true;
        return new ProtocolCtor(...args);
      };
    }

    return () => new ProtocolCtor(...args);
  }

  private _setCloseState({
    kind,
    reason,
  }: {
    kind: ProtocolCloseKind;
    reason?: string | null;
  }): void {
    if (this._closeKind == null) {
      this._closeKind = kind;
    }
    if (this._closeReason == null && reason != null && reason.trim().length > 0) {
      this._closeReason = reason.trim();
    }
  }

  public addHandler(type: string, handler: MessageHandler): void {
    if (this.handlers[type] !== undefined) {
      throw new Error(`already registered handler for ${type}`);
    }
    this.handlers[type] = handler;
  }

  public removeHandler(type: string, handler: MessageHandler): void {
    const current = this.handlers[type];
    if (current !== handler) {
      throw new Error(`handler mismatch for ${type}`);
    }
    delete this.handlers[type];
  }

  public getHandler(type: string): MessageHandler | undefined {
    return this.handlers[type];
  }

  public async handleMessage(messageId: number, type: string, data: Uint8Array): Promise<void> {
    const handler = this.handlers[type] ?? this.handlers["*"];
    if (handler == null) {
      const unpacked = unpackMessage(data);
      console.warn(`No handler for message type ${type}; data:`, unpacked);
      return;
    }
    await handler(this, messageId, type, data);
  }

  public getNextMessageId(): number {
    return this._id++;
  }

  public sendNowait(type: string, data: Uint8Array, { id }: { id?: number } = {}): number {
    if (this._sendError != null) {
      throw this._sendError;
    }
    if (this._closed) {
      throw new Error("protocol is closed");
    }
    const message = new ProtocolMessage({ id: id ?? this.getNextMessageId(), type, data });
    this._send.add(message);
    return message.id;
  }

  public async send(type: string, data: Uint8Array, id?: number): Promise<void> {
    const message = new ProtocolMessage({ id: id ?? this.getNextMessageId(), type, data });
    if (this._sendError != null) {
      throw this._sendError;
    }
    if (this._closed) {
      throw new Error("protocol is closed");
    }
    this._send.add(message);
    await message.sent.fut;
  }

  public async sendJson(object: unknown): Promise<void> {
    await this.send("application/json", encoder.encode(JSON.stringify(object)));
  }

  public start({
    onMessage,
    onDone,
    onError,
  }: {
    onMessage?: MessageHandler;
    onDone?: () => void;
    onError?: (error: unknown) => void;
  } = {}): void {
    if (this._closed) throw new Error("protocol is closed");
    if (this._sendLoop != null) {
      throw new Error("protocol already started");
    }
    if (onMessage != null) {
      this.addHandler("*", onMessage);
    }
    this._open = true;
    this._receiveErrorHandler = onError;
    this.channel.start(this.onDataReceived.bind(this), {
      onDone: () => {
        if (this._done.completed) return;
        this._setCloseState({ kind: ProtocolCloseKind.SERVER });
        this._shutdown();
        if (!this._done.completed) {
          this._done.complete(null);
        }
        onDone?.();
      },
      onError: (error: unknown) => {
        if (this._done.completed) return;
        this._setCloseState({
          kind: ProtocolCloseKind.ERROR,
          reason: error instanceof Error ? error.message : String(error),
        });
        this._shutdown();
        if (!this._done.completed) {
          this._done.complete(error);
          onError?.(error);
        }
      },
    });
    this._sendLoop = this._runSendLoop(onError);
  }

  public close(): void {
    this._setCloseState({ kind: ProtocolCloseKind.CLIENT });
    this._shutdown();
    this.channel.dispose();
    if (!this._done.completed) {
      this._done.complete(null);
    }
  }

  public dispose(): void {
    this.close();
  }

  private _shutdown(): void {
    if (this._closed) {
      return;
    }
    this._closed = true;
    this._open = false;
    this._resetReceive();
    this._send.close();
  }

  private async _runSendLoop(onError?: (error: unknown) => void): Promise<void> {
    for await (const message of this._send.stream()) {
      try {
        const packets = Math.ceil(message.data.length / 1024);

        const header = new Uint8Array(16);
        const headerView = new DataView(header.buffer);
        headerView.setUint32(0, Math.floor(message.id / 2 ** 32), false);
        headerView.setUint32(4, message.id & 0xffffffff, false);
        headerView.setUint32(8, 0, false);
        headerView.setUint32(12, packets, false);

        await this.channel.sendData(mergeUint8Arrays(header, encoder.encode(message.type)));

        for (let i = 0; i < packets; i += 1) {
          const packetHeader = new Uint8Array(12);
          const packetHeaderView = new DataView(packetHeader.buffer);
          packetHeaderView.setUint32(0, Math.floor(message.id / 2 ** 32), false);
          packetHeaderView.setUint32(4, message.id & 0xffffffff, false);
          packetHeaderView.setUint32(8, i + 1, false);

          await this.channel.sendData(
            mergeUint8Arrays(
              packetHeader,
              message.data.subarray(i * 1024, Math.min((i + 1) * 1024, message.data.length)),
            ),
          );
        }

        if (!message.sent.completed) {
          message.sent.complete();
        }
      } catch (error) {
        this._sendError = error;
        this._setCloseState({
          kind: ProtocolCloseKind.ERROR,
          reason: error instanceof Error ? error.message : String(error),
        });
        if (!message.sent.completed) {
          message.sent.completeError(error);
        }
        this._shutdown();
        if (!this._done.completed) {
          this._done.complete(error);
          onError?.(error);
        }
        return;
      }
    }
  }

  public onDataReceived(dataPacket: Uint8Array): void {
    if (this._closed) return;
    if (dataPacket.byteLength < 12) {
      this._resetReceive();
      this._recvState = "error";
      return;
    }
    const dataView = new DataView(dataPacket.buffer, dataPacket.byteOffset, dataPacket.byteLength);
    const messageId = dataView.getUint32(4, false) + dataView.getUint32(0, false) * 2 ** 32;
    const packet = dataView.getUint32(8, false);
    if (packet !== this._recvPacketId) {
      this._resetReceive();
      this._recvState = "error";
      return;
    }
    const limits = this._receiveLimits;
    if (packet === 0) {
      this._resetReceive();
      if (dataPacket.byteLength < 16) { this._recvState = "error"; return; }
      const total = dataView.getUint32(12, false);
      const typeBytes = dataPacket.byteLength - 16;
      if (total > limits.maxFragments || typeBytes > limits.maxTypeBytes) {
        this._failReceive("protocol receive header exceeds limits");
        return;
      }
      if (typeBytes > limits.maxMessageBytes ||
          typeBytes > limits.maxPendingBytes - this._pendingReceiveBytes ||
          this._pendingReceiveMessages >= limits.maxPendingMessages) {
        this._failReceive("protocol receive pending work exceeds limits");
        return;
      }
      try {
        this._recvType = new TextDecoder("utf-8", { fatal: true }).decode(dataPacket.subarray(16));
      } catch {
        this._failReceive("protocol message type is not valid UTF-8");
        return;
      }
      this._recvPacketTotal = total;
      this._recvMessageId = messageId;
      this._recvBytes = typeBytes;
      this._recvReserved = true;
      this._pendingReceiveBytes += typeBytes;
      this._pendingReceiveMessages += 1;
      if (total === 0) {
        this._completeReceive();
      } else {
        this._recvPacketId = 1;
        this._recvState = "processing";
        this._assemblyTimer = setTimeout(() => {
          this._assemblyTimer = null;
          this._failReceive("protocol receive assembly timed out");
        }, limits.assemblyTimeoutMs);
      }
      return;
    }
    if (this._recvState !== "processing" || messageId !== this._recvMessageId) {
      this._resetReceive();
      this._recvState = "error";
      return;
    }
    const chunkBytes = dataPacket.byteLength - 12;
    if (chunkBytes > limits.maxMessageBytes - this._recvBytes ||
        chunkBytes > limits.maxPendingBytes - this._pendingReceiveBytes) {
      this._failReceive("protocol receive message or pending bytes exceed limits");
      return;
    }
    this._recvBytes += chunkBytes;
    this._recvPayloadBytes += chunkBytes;
    this._pendingReceiveBytes += chunkBytes;
    // A view could retain an arbitrarily larger backing buffer supplied by a
    // custom channel. Retain only the validated fragment bytes.
    this._recvPackets.push(new Uint8Array(dataPacket.subarray(12)));
    if (this._recvPacketTotal === this._recvPacketId) {
      this._completeReceive();
    } else {
      this._recvPacketId += 1;
    }
  }

  private _failReceive(reason: string): void {
    if (this._closed) return;
    const error = new Error(reason);
    this._setCloseState({ kind: ProtocolCloseKind.ERROR, reason });
    this._shutdown();
    if (!this._done.completed) this._done.complete(error);
    this.channel.dispose();
    this._receiveErrorHandler?.(error);
  }

  private _resetReceive(): void {
    if (this._assemblyTimer != null) clearTimeout(this._assemblyTimer);
    this._assemblyTimer = null;
    if (this._recvReserved) {
      this._pendingReceiveBytes -= this._recvBytes;
      this._pendingReceiveMessages -= 1;
    }
    this._recvReserved = false;
    this._recvBytes = 0;
    this._recvPayloadBytes = 0;
    this._recvPackets = [];
    this._recvState = "ready";
    this._recvPacketId = 0;
    this._recvPacketTotal = 0;
    this._recvType = "";
    this._recvMessageId = -1;
  }

  private _completeReceive(): void {
    const data = new Uint8Array(this._recvPayloadBytes);
    let offset = 0;
    for (const fragment of this._recvPackets) {
      data.set(fragment, offset);
      offset += fragment.byteLength;
    }
    const messageId = this._recvMessageId;
    const type = this._recvType;
    const reservedBytes = this._recvBytes;
    // Preserve concurrent dispatch, retaining its budget through completion.
    this._recvReserved = false;
    this._resetReceive();
    void this.handleMessage(messageId, type, data).catch((error: unknown) => {
      console.error("unhandled protocol message handler error", error);
    }).finally(() => {
      this._pendingReceiveBytes -= reservedBytes;
      this._pendingReceiveMessages -= 1;
    });
  }

}

export class WebSocketClientProtocol extends Protocol<WebSocketProtocolChannel> {
  private readonly _url: string;

  constructor({ url, token = null, tokenProvider }: { url: string; token?: string | null; tokenProvider?: () => string | undefined | Promise<string | undefined> }) {
    super({
      channel: new WebSocketProtocolChannel({ url, jwt: token, tokenProvider }),
    });
    this._url = url;
  }

  public static withIAP({ url = "./.well-known/meshagent/room/connect" }: { url?: string } = {}): WebSocketClientProtocol {
    return new WebSocketClientProtocol({ url, token: null });
  }

  public override get url(): string {
    return this._url;
  }

  public override get token(): string | null {
    return this.channel.jwt;
  }
}
