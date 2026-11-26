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

type SendMail = (projectId: string, address: string, request: MailSendRequest) => Promise<MailSubmission>;

export class MailboxClient {
    constructor(private readonly sendRequest: (request: MailSendRequest) => Promise<MailSubmission>) {}

    send(request: MailSendRequest): Promise<MailSubmission> {
        return this.sendRequest(request);
    }
}

export class ProjectMailboxesClient {
    constructor(private readonly sendRequest: (address: string, request: MailSendRequest) => Promise<MailSubmission>) {}

    mailbox(address: string): MailboxClient {
        return new MailboxClient(request => this.sendRequest(address, request));
    }
}

export class MailboxesClient {
    constructor(private readonly sendRequest: SendMail) {}

    forProject({ projectId }: { projectId: string }): ProjectMailboxesClient {
        return new ProjectMailboxesClient((address, request) => this.sendRequest(projectId, address, request));
    }
}
