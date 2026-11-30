export interface MailAddress {
    email: string;
    name?: string;
}

export interface MailPersonalization {
    to: MailAddress[];
    cc?: MailAddress[];
    bcc?: MailAddress[];
    subject?: string;
}

export interface MailContent {
    type: "text/plain" | "text/html";
    value: string;
}

export interface MailAttachment {
    filename: string;
    content: string;
    type?: string;
    disposition?: "attachment" | "inline";
    content_id?: string;
}

export interface MailSendRequest {
    from?: MailAddress;
    personalizations: MailPersonalization[];
    subject?: string;
    content: MailContent[];
    reply_to?: MailAddress;
    attachments?: MailAttachment[];
    headers?: Record<string, string>;
}

export interface MailMessageSubmission {
    message_id: string;
    accepted_recipients: number;
    rejected_recipients: number;
}

export interface MailSubmission {
    submission_id: string;
    messages: MailMessageSubmission[];
}

export type MailboxDeliveryStatus = "accepted" | "deferred" | "delivered" | "failed";
export type MailboxDeliveryEventType = "accepted" | "temporary_failed" | "delivered" | "permanent_failed";

interface MailboxDeliveryDetails {
    smtp_code?: number | null;
    enhanced_smtp_code?: string | null;
    reason?: string | null;
    description?: string | null;
    mx_host?: string | null;
    tls?: boolean | null;
    certificate_verified?: boolean | null;
}

export interface MailboxDelivery extends MailboxDeliveryDetails {
    id: string;
    submission_id: string;
    recipient: string;
    message_id: string;
    status: MailboxDeliveryStatus;
    submitted_at: string;
    status_at: string;
    attempt_count: number;
}

export interface MailboxDeliveryEvent extends MailboxDeliveryDetails {
    id: string;
    delivery_id: string;
    provider: string;
    provider_event_id: string;
    event_type: MailboxDeliveryEventType;
    status: MailboxDeliveryStatus;
    occurred_at: string;
    received_at: string;
    attempt_no?: number | null;
}

export interface MailboxDeliveriesPage {
    deliveries: MailboxDelivery[];
    total: number;
}

export interface MailboxDeliveryEventsPage {
    events: MailboxDeliveryEvent[];
    total: number;
}

export interface MailboxPageOptions {
    count?: number;
    offset?: number;
}

export interface MailboxDeliveryFilters extends MailboxPageOptions {
    status?: MailboxDeliveryStatus;
    recipient?: string;
    messageId?: string;
}

type SendMail = (projectId: string, address: string, request: MailSendRequest) => Promise<MailSubmission>;
type ReadDelivery = <T>(path: string, query?: Record<string, string | number | undefined>) => Promise<T>;
type SelectMailbox = (projectId: string, address: string) => MailboxClient;

export class MailboxClient {
    constructor(
        private readonly sendRequest: (request: MailSendRequest) => Promise<MailSubmission>,
        private readonly readDelivery: ReadDelivery = async () => { throw new Error("Mailbox delivery transport is unavailable."); },
    ) {}

    send(request: MailSendRequest): Promise<MailSubmission> {
        return this.sendRequest(request);
    }

    listDeliveries({ count = 100, offset = 0, status, recipient, messageId }: MailboxDeliveryFilters = {}): Promise<MailboxDeliveriesPage> {
        return this.readDelivery("", { count, offset, status, recipient: recipient?.trim() ? recipient : undefined, message_id: messageId?.trim() ? messageId : undefined });
    }

    async getDelivery(deliveryId: string): Promise<MailboxDelivery> {
        const { delivery } = await this.readDelivery<{ delivery: MailboxDelivery }>(`/${encodeURIComponent(deliveryId)}`);
        return delivery;
    }

    listDeliveryEvents(deliveryId: string, { count = 100, offset = 0 }: MailboxPageOptions = {}): Promise<MailboxDeliveryEventsPage> {
        return this.readDelivery(`/${encodeURIComponent(deliveryId)}/events`, { count, offset });
    }
}

export class ProjectMailboxesClient {
    constructor(
        private readonly sendRequest: (address: string, request: MailSendRequest) => Promise<MailSubmission>,
        private readonly selectMailbox?: (address: string) => MailboxClient,
    ) {}

    mailbox(address: string): MailboxClient {
        return this.selectMailbox?.(address) ?? new MailboxClient(request => this.sendRequest(address, request));
    }
}

export class MailboxesClient {
    constructor(private readonly sendRequest: SendMail, private readonly selectMailbox?: SelectMailbox) {}

    forProject({ projectId }: { projectId: string }): ProjectMailboxesClient {
        const selectMailbox = this.selectMailbox;
        return new ProjectMailboxesClient(
            (address, request) => this.sendRequest(projectId, address, request),
            selectMailbox && (address => selectMailbox(projectId, address)),
        );
    }
}
