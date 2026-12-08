import WebSocket from "isomorphic-ws";
import {
    BinaryContent, ControlContent, type Content, EmptyContent, ErrorContent, FileContent,
    JsonContent, LinkContent, TextContent, unpackContentParts,
} from "./response.js";
import { unpackMessage } from "./utils.js";

export const toolkitContentType = "application/vnd.meshagent.tool-content";
const maxEventSize = 4 * 1024 * 1024;
type Frame = [Record<string, any>, Uint8Array];
type ToolError = (status: number, code: string | undefined, message: string) => Error;

export function toolkitHttpRequest(input: Content): { headers: Record<string, string>; body: Uint8Array | string } {
    if (input instanceof JsonContent) {
        return { headers: { "Content-Type": "application/json" }, body: JSON.stringify(input.json) };
    }
    if (input instanceof TextContent) {
        return { headers: { "Content-Type": "text/plain; charset=utf-8" }, body: input.text };
    }
    if (input instanceof FileContent) {
        const filename = encodeURIComponent(input.name).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`);
        return {
            headers: { "Content-Type": input.mimeType, "Content-Disposition": `attachment; filename*=UTF-8''${filename}` },
            body: input.data,
        };
    }
    if (input instanceof BinaryContent && Object.keys(input.headers).length === 0) {
        return { headers: { "Content-Type": "application/octet-stream" }, body: input.data };
    }
    return { headers: { "Content-Type": toolkitContentType }, body: input.pack() };
}

export async function toolkitHttpResult(response: Response): Promise<Content> {
    if (response.status === 204) return new EmptyContent();
    const mediaType = response.headers.get("Content-Type")?.split(";", 1)[0].toLowerCase();
    const filename = /(?:^|;)\s*filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
    if (filename && mediaType) {
        return new FileContent({ name: decodeURIComponent(filename), mimeType: mediaType, data: new Uint8Array(await response.arrayBuffer()) });
    }
    switch (mediaType) {
        case "application/json": {
            const json = await response.json();
            if (typeof json !== "object" || json === null || Array.isArray(json)) {
                throw new Error("Invalid toolkit JSON response");
            }
            return new JsonContent({ json: json as Record<string, unknown> });
        }
        case "text/plain": return new TextContent({ text: await response.text() });
        case "application/octet-stream": return new BinaryContent({ data: new Uint8Array(await response.arrayBuffer()) });
        case "application/linkset+json": {
            const { linkset } = await response.json() as { linkset: { item: { href: string; title?: string }[] }[] };
            const { href, title } = linkset[0].item[0];
            return new LinkContent({ url: href, name: title ?? "" });
        }
        case "application/problem+json": {
            const { detail, code } = await response.json() as { detail: string; code?: number };
            return new ErrorContent({ text: detail, code });
        }
        case toolkitContentType: return unpackContentParts(...unpackMessage(new Uint8Array(await response.arrayBuffer())));
        default: throw new Error("Unexpected toolkit HTTP response media type");
    }
}

export async function* toolkitSse(body: ReadableStream<Uint8Array>): AsyncGenerator<Frame> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) return;
            buffer += decoder.decode(value, { stream: true });
            let boundary: number;
            while ((boundary = buffer.indexOf("\n\n")) >= 0) {
                if (boundary > maxEventSize) throw new Error("Toolkit SSE event is too large");
                const event = buffer.slice(0, boundary);
                buffer = buffer.slice(boundary + 2);
                const data = event.split("\n").filter(line => line.startsWith("data:"))
                    .map(line => line.slice(5).trimStart()).join("\n");
                if (data) {
                    const value = JSON.parse(data);
                    const payload = Uint8Array.from(atob(value.data ?? ""), char => char.charCodeAt(0));
                    yield [value.content, payload];
                }
            }
            if (buffer.length > maxEventSize) throw new Error("Toolkit SSE event is too large");
        }
    } finally {
        await reader.cancel();
        reader.releaseLock();
    }
}

export function isToolkitInputStream(input: Content | AsyncIterable<Content>): input is AsyncIterable<Content> {
    return typeof (input as AsyncIterable<Content>)[Symbol.asyncIterator] === "function";
}

export async function* toolkitWebsocket(
    url: URL, token: string | undefined, input: Content | AsyncIterable<Content>, error: ToolError,
): AsyncGenerator<Frame> {
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const protocols = ["meshagent.toolkit.v1"];
    if (token) protocols.push(`meshagent-room.${token}`);
    const socket = new WebSocket(url.toString(), protocols);
    socket.binaryType = "arraybuffer";
    let producer: AsyncIterator<Content> | undefined;
    let opened = false;
    const frames = new ReadableStream<Uint8Array>({
        start(controller) {
            socket.addEventListener("message", event => {
                if (!(event.data instanceof ArrayBuffer) || (controller.desiredSize ?? 0) < 1) {
                    controller.error(new Error("Invalid or excessive toolkit WebSocket data"));
                    socket.close();
                    return;
                }
                controller.enqueue(new Uint8Array(event.data));
            });
            socket.addEventListener("close", () => {
                try { controller.close(); } catch { /* Reader already closed. */ }
            });
            socket.addEventListener("error", () => controller.error(error(
                502, "transport_error", opened ? "Toolkit WebSocket failed" : "Toolkit WebSocket connection failed",
            )));
            socket.addEventListener("open", async () => {
                opened = true;
                try {
                    if (isToolkitInputStream(input)) {
                        socket.send(new ControlContent({ method: "open" }).pack());
                        producer = input[Symbol.asyncIterator]();
                        while (socket.readyState === WebSocket.OPEN) {
                            const item = await producer.next();
                            if (socket.readyState !== WebSocket.OPEN) break;
                            if (item.done) {
                                socket.send(new ControlContent({ method: "close" }).pack());
                                break;
                            }
                            while (socket.bufferedAmount > 1024 * 1024 && socket.readyState === WebSocket.OPEN) {
                                await new Promise(resolve => setTimeout(resolve, 5));
                            }
                            if (socket.readyState === WebSocket.OPEN) socket.send(item.value.pack());
                        }
                    } else {
                        socket.send(input.pack());
                    }
                } catch (error) {
                    controller.error(error);
                    socket.close();
                }
            });
        },
    }, { highWaterMark: 1024 * 1024 * 4, size: frame => Math.max(frame.byteLength, 1) });
    const reader = frames.getReader();
    try {
        while (true) {
            const next = await reader.read();
            if (next.done) return;
            yield unpackMessage(next.value);
        }
    } finally {
        socket.close();
        void producer?.return?.().catch(() => {});
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}

export async function toolkitResult(frames: AsyncGenerator<Frame>, error: ToolError): Promise<Content | AsyncIterable<Content>> {
    function close(header: Frame[0]): void {
        if (header.type !== "control" || header.method !== "close") throw new Error("Toolkit returned an unexpected frame");
        if (header.error) {
            const failure = header.error;
            throw error(failure.status ?? 502, failure.code, failure.message ?? "Toolkit invocation failed");
        }
        if ((header.status_code ?? 1000) !== 1000) throw new Error("Toolkit stream failed");
    }
    async function* stream(): AsyncGenerator<Content> {
        try {
            for await (const [header, payload] of frames) {
                if (header.type === "control") {
                    close(header);
                    return;
                }
                yield unpackContentParts(header, payload);
            }
            throw new Error("Toolkit disconnected before closing its stream");
        } finally {
            await frames.return(undefined);
        }
    }
    let streaming = false;
    try {
        const first = await frames.next();
        if (first.done) throw new Error("Toolkit disconnected before returning a result");
        const [header, payload] = first.value;
        if (header.type === "control") {
            if (header.method === "open") {
                streaming = true;
                return stream();
            }
            close(header);
            throw new Error("Toolkit returned no result");
        }
        const terminal = await frames.next();
        if (terminal.done) throw new Error("Toolkit disconnected before completing the result");
        close(terminal.value[0]);
        return unpackContentParts(header, payload);
    } finally {
        if (!streaming) await frames.return(undefined);
    }
}
