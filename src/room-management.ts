import type { ContainerSpec, ToolkitServiceSpec } from "./meshagent-client.js";

export interface RoomIapSession {
    id: string;
    user_id: string;
    email: string;
    client_type: string;
    created_at: string;
    last_seen_at: string;
    expires_at: string;
    first_name?: string | null;
    last_name?: string | null;
    client_name?: string | null;
    operating_system?: string | null;
    device_class?: string | null;
    friendly_name?: string | null;
    city?: string | null;
    region?: string | null;
    country_code?: string | null;
    revoked_at?: string | null;
}

export type StorageConfig = { anonymous?: boolean; prefix?: string } & (
    | { provider: "gcs"; bucket: string }
    | { provider: "s3"; bucket: string; region: string }
    | { provider: "azure"; account: string; container: string }
);

export type StorageCredentials =
    | { provider: "gcs"; service_account_json: Record<string, unknown> }
    | { provider: "s3"; access_key_id: string; secret_access_key: string; session_token?: string }
    | ({ provider: "azure" } & ({ account_key: string; sas_token?: never } | { account_key?: never; sas_token: string }));

export interface StorageConnectionRequest {
    name: string;
    config: StorageConfig;
    credentials?: StorageCredentials | null;
}

export interface StorageConnection {
    id: string;
    room_id: string;
    name: string;
    config: StorageConfig;
    revision: number;
    created_at: string;
    updated_at: string;
}

export interface StorageVolumeCreate {
    name: string;
    description?: string;
    metadata?: Record<string, unknown>;
    annotations?: Record<string, string>;
    storage_class?: "standard" | "juice" | "zerofs";
    max_size_mb?: number | null;
}

export interface StorageVolume extends StorageVolumeCreate {
    id: string;
    room_id: string;
    subpath: string;
    phase: "pending" | "bound" | "deleting" | "failed";
    provisioned: boolean;
    reconcile_error?: string | null;
    created_at: string;
    updated_at: string;
}

export type ScheduledTaskScriptSpec = Pick<ToolkitServiceSpec, "run_as" | "connections" | "environment"> & {
    type?: "python";
    source: string;
    entrypoint?: string;
};

export type ScheduledTaskSpec = {
    version?: "v1";
    kind?: "ScheduledTask";
    metadata?: { name?: string; annotations?: Record<string, string> };
    schedule: string;
    active?: boolean;
    once?: boolean;
} & (
    | { queue: { name: string; payload?: Record<string, unknown>; storage_write_path?: string }; container?: never; script?: never }
    | { queue?: never; container: ContainerSpec; script?: never }
    | { queue?: never; container?: never; script: ScheduledTaskScriptSpec }
);
