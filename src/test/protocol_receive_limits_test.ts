import { expect } from "chai";
import { Buffer } from "node:buffer";
import { Protocol, ProtocolChannel, ProtocolCloseKind } from "../protocol.js";
import { RoomClient } from "../room-client.js";

class TestChannel implements ProtocolChannel {
  disposed = false;
  start(): void {}
  dispose(): void { this.disposed = true; }
  async sendData(): Promise<void> {}
}

const encode = new TextEncoder();
const pause = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function header(id: number, total: number, type = encode.encode("test")): Uint8Array {
  const bytes = new Uint8Array(16 + type.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, id);
  view.setUint32(12, total);
  bytes.set(type, 16);
  return bytes;
}
function chunk(id: number, index: number, payload: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(12 + payload.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, id);
  view.setUint32(8, index);
  bytes.set(payload, 12);
  return bytes;
}

describe("protocol receive limits", () => {
  it("copies Node Buffer fragments instead of retaining their backing allocation", async () => {
    const protocol = new Protocol({ channel: new TestChannel() });
    let delivered: Uint8Array | undefined;
    protocol.addHandler("test", (_p, _id, _type, data) => { delivered = data; });
    protocol.onDataReceived(header(1, 2));
    const backing = Buffer.alloc(8192);
    const first = backing.subarray(128, 142);
    first.set(chunk(1, 1, encode.encode("ok")));
    protocol.onDataReceived(first);
    backing.fill(0);
    protocol.onDataReceived(chunk(1, 2, encode.encode("!")));
    expect(delivered).to.deep.equal(encode.encode("ok!"));
    protocol.close();
  });

  it("notifies receive errors once, including assembly timeouts", async () => {
    for (const timeout of [false, true]) {
      const protocol = new Protocol({ channel: new TestChannel(), receiveLimits: { assemblyTimeoutMs: 20 } });
      const errors: unknown[] = [];
      protocol.start({ onError: (error) => { errors.push(error); } });
      protocol.onDataReceived(header(1, timeout ? 1 : 0xffffffff));
      await pause(50);
      protocol.onDataReceived(header(2, 0xffffffff));
      expect(errors).to.have.length(1);
      expect(await protocol.done).to.equal(errors[0]);
    }
  });

  it("rejects room startup when the peer violates receive limits before ready", async () => {
    const protocol = new Protocol({ channel: new TestChannel() });
    const room = new RoomClient({ protocolFactory: () => protocol, reconnectTimeout: 0 });
    try {
      const starting = room.start().then(() => null, (error: unknown) => error);
      protocol.onDataReceived(header(1, 0xffffffff));
      const error = await Promise.race([starting, pause(500).then(() => "startup hung")]);
      expect(error).to.be.instanceOf(Error);
      expect(protocol.closeKind).to.equal(ProtocolCloseKind.ERROR);
    } finally {
      room.dispose();
    }
  });

  it("rejects unrestricted counts, oversized types, and invalid UTF-8", () => {
    for (const input of [header(1, 0xffffffff), header(1, 0, new Uint8Array(1025)), header(1, 0, new Uint8Array([255]))]) {
      const channel = new TestChannel();
      const protocol = new Protocol({ channel });
      protocol.onDataReceived(input);
      expect(protocol.closeKind).to.equal(ProtocolCloseKind.ERROR);
      expect(protocol.isClosed).to.equal(true);
      expect(channel.disposed).to.equal(true);
      expect(() => protocol.start()).to.throw("closed");
    }
  });

  it("counts the type and aggregate fragments, and ignores input after failure", () => {
    const protocol = new Protocol({ channel: new TestChannel(), receiveLimits: { maxMessageBytes: 8 } });
    let delivered = 0;
    protocol.addHandler("test", () => { delivered += 1; });
    protocol.onDataReceived(header(1, 3));
    protocol.onDataReceived(chunk(1, 1, encode.encode("1234")));
    expect(protocol.isClosed).to.equal(false);
    protocol.onDataReceived(chunk(1, 2, encode.encode("5")));
    expect(protocol.closeKind).to.equal(ProtocolCloseKind.ERROR);
    protocol.onDataReceived(header(2, 0));
    expect(delivered).to.equal(0);
  });

  it("bounds concurrent empty handlers without serializing them", async () => {
    const protocol = new Protocol({ channel: new TestChannel(), receiveLimits: { maxPendingMessages: 2 } });
    let delivered = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    protocol.addHandler("test", async () => { delivered += 1; await gate; });
    protocol.onDataReceived(header(1, 0));
    protocol.onDataReceived(header(2, 0));
    expect(delivered).to.equal(2);
    expect(protocol.isClosed).to.equal(false);
    protocol.onDataReceived(header(3, 0));
    expect(delivered).to.equal(2);
    expect(protocol.closeKind).to.equal(ProtocolCloseKind.ERROR);
    release();
    await pause();
  });

  it("holds completed handler bytes in the aggregate budget", async () => {
    const protocol = new Protocol({ channel: new TestChannel(), receiveLimits: { maxPendingBytes: 10 } });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    protocol.addHandler("test", () => gate);
    protocol.onDataReceived(header(1, 1));
    protocol.onDataReceived(chunk(1, 1, encode.encode("12")));
    protocol.onDataReceived(header(2, 1));
    protocol.onDataReceived(chunk(2, 1, encode.encode("x")));
    expect(protocol.closeKind).to.equal(ProtocolCloseKind.ERROR);
    release();
    await pause();
  });

  it("expires incomplete assembly without more input and cancels completed deadlines", async () => {
    const incomplete = new Protocol({ channel: new TestChannel(), receiveLimits: { assemblyTimeoutMs: 20 } });
    incomplete.onDataReceived(header(1, 2));
    incomplete.onDataReceived(chunk(1, 1, encode.encode("partial")));
    const completed = new Protocol({ channel: new TestChannel(), receiveLimits: { assemblyTimeoutMs: 20 } });
    let delivered: Uint8Array | undefined;
    completed.addHandler("test", (_p, _id, _type, data) => { delivered = data; });
    completed.onDataReceived(header(1, 1));
    completed.onDataReceived(chunk(1, 1, encode.encode("complete")));
    await pause(60);
    expect(incomplete.closeKind).to.equal(ProtocolCloseKind.ERROR);
    expect(completed.isClosed).to.equal(false);
    expect(delivered).to.deep.equal(encode.encode("complete"));
    completed.close();
  });

  it("clears partial data and reservations after ordering or identity errors", async () => {
    for (const wrongId of [false, true]) {
      const protocol = new Protocol({ channel: new TestChannel(), receiveLimits: { maxPendingMessages: 1, maxPendingBytes: 8 } });
      const deliveries: Uint8Array[] = [];
      protocol.addHandler("test", (_p, _id, _type, data) => { deliveries.push(data); });
      protocol.onDataReceived(header(1, 3));
      protocol.onDataReceived(chunk(1, 1, encode.encode("1234")));
      protocol.onDataReceived(chunk(wrongId ? 2 : 1, wrongId ? 2 : 9, encode.encode("bad")));
      protocol.onDataReceived(header(3, 0));
      expect(deliveries).to.deep.equal([new Uint8Array()]);
      expect(protocol.isClosed).to.equal(false);
      await pause();
      protocol.onDataReceived(header(4, 0));
      expect(deliveries.length).to.equal(2);
      expect(protocol.isClosed).to.equal(false);
      protocol.close();
    }
  });

  it("copies accepted offset views and preserves a legitimate large message", () => {
    const protocol = new Protocol({ channel: new TestChannel() });
    const deliveries: Uint8Array[] = [];
    protocol.addHandler("test", (_p, _id, _type, data) => { deliveries.push(data); });
    protocol.onDataReceived(header(1, 2));
    const backing = new Uint8Array(100_000);
    const offsetView = backing.subarray(100, 115);
    offsetView.set(chunk(1, 1, encode.encode("abc")));
    protocol.onDataReceived(offsetView);
    backing.fill(0);
    protocol.onDataReceived(chunk(1, 2, encode.encode("def")));
    expect(deliveries[0]).to.deep.equal(encode.encode("abcdef"));
    protocol.onDataReceived(header(2, 100));
    for (let index = 1; index <= 100; index += 1) {
      protocol.onDataReceived(chunk(2, index, new Uint8Array(1000).fill(7)));
    }
    expect(deliveries[1]).to.deep.equal(new Uint8Array(100_000).fill(7));
    expect(protocol.isClosed).to.equal(false);
    protocol.close();
  });

  it("releases assembly on close and rejects malformed limit configuration", async () => {
    const protocol = new Protocol({ channel: new TestChannel(), receiveLimits: { assemblyTimeoutMs: 20 } });
    protocol.onDataReceived(header(1, 2));
    protocol.onDataReceived(chunk(1, 1, encode.encode("partial")));
    protocol.close();
    protocol.onDataReceived(header(2, 1));
    await pause(40);
    expect(protocol.closeKind).to.equal(ProtocolCloseKind.CLIENT);
    for (const maxMessageBytes of [0, -1, NaN, Infinity, 1.5]) {
      expect(() => new Protocol({ channel: new TestChannel(), receiveLimits: { maxMessageBytes } })).to.throw(RangeError);
    }
  });
});
