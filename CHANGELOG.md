## [0.62.0]
- Added `room_pool_manager` and `network_admin` to NodeJS/TypeScript project-role types, validation, and project-member role handling.

## [0.61.5]
- Stability

## [0.61.4]
- Stability

## [0.61.3]
- Breaking: removed the WASI Code Mode JavaScript component and Node/npm componentization build path; Codex packaging now uses the native Code Mode host.

## [0.61.2]
- Added a WASI Code Mode component build using `@bytecodealliance/componentize-js` 0.19.3 and `@bytecodealliance/preview2-shim` 0.32.0.

## [0.61.1]
- Added wildcard `run_as` scopes with normalization and serialization support.
- Added typed toolkit connection variants for external URLs and authenticated MeshAgent `run_as` connections.

## [0.61.0]
- Stability

## [0.60.6]
- Stability

## [0.60.5]
- Stability

## [0.60.4]
- Stability

## [0.60.3]
- Stability

## [0.60.2]
- Added Streamdown-based streaming Markdown rendering, incomplete-fence handling, customizable syntax highlighting, Prism exports, and highlighted file previews.
- Improved chat timelines with relative timestamps, message grouping, processing status, cancellation, byte/line progress, smooth bottom-following, and virtualized scroll restoration.
- Added a room todo-assistant scaffold with React chat UI, managed-agent configuration, room toolkit access, and WebSocket messaging.
- Added `streamdown` ^2.8.1 and React/React DOM ^19.1.8; removed `react-markdown` ^10.1.0, `rehype-highlight` ^7.0.2, `rehype-sanitize` ^6.0.0, and `remark-gfm` ^4.0.1.
- Replaced `@kayahr/text-encoding` ^2.0.0 with native `TextEncoder` and `TextDecoder`; runtimes without these globals now require a polyfill.

## [0.60.1]
- Added a dedicated `@meshagent/meshagent-tailwind/chat` entry point with ESM, CommonJS, and TypeScript support that keeps meeting and LiveKit dependencies out of chat bundles.
- Added HTTP room toolkit transport support to the TypeScript client with native content negotiation and packed-content fallback.
- Added JavaScript website and SQLite todo-app project templates; the todo-app template uses `esbuild` `0.28.0`.

## [0.60.0]
- Stability

## [0.59.10]
- Stability

## [0.59.9]
- Stability

## [0.59.8]
- Stability

## [0.59.7]
- Stability

## [0.59.6]
- Stability

## [0.59.5]
- Stability

## [0.59.4]
- Added loopback- and same-origin-only room WebSocket proxying through `attachLocalRoomWebSocketProxy`, with invalid and remote callers rejected.
- Updated generated development templates to bind to `127.0.0.1` and use the local-only proxy entry point.
- Improved proxy URL parsing and HTTP status responses, including explicit 403 handling.
- React room connections now refresh authorization on reconnect without capturing stale authorization callbacks.
- React authentication now defaults to the HTTPS MeshAgent API endpoint.
- React trace filtering is cycle-safe, trace-aware, and exported for reuse.
- Tailwind chat components now expose stable CSS hooks and support presentation-only user display names.
- Bounded nested tool-argument traversal in Tailwind chat status rendering.
- Added `jsdom` 29.1.1 and `react-dom` 19.1.8 development dependencies.

## [0.59.3]
- Stability

## [0.59.2]
- Stability

## [0.59.1]
- Stability

## [0.59.0]

- Added room- and managed-agent-scoped REST clients for files, datasets, SQLite, services, routes, storage, sessions, scheduled tasks, queues, and toolkits.
- Added typed mailbox APIs for sending messages and reading deliveries and delivery events. The JavaScript client also exports mailbox support.
- Added typed toolkit SSE/WebSocket streaming with streamed inputs, outputs, and structured errors.
- Added HTTP room-data support for dataset and SQLite operations, Arrow streaming, multipart uploads, and table watches.
- Added site-scoped file targets and typed storage, scheduled-script, and room-management models.
- Removed unscoped top-level file access. Use the `files` property on a room or managed-agent client.

## [0.58.2]
- Updated TypeScript `listVersions` to transparently fetch paginated dataset histories while preserving oldest-to-newest results and validating pagination cursors.

## [0.58.1]
- Managed Agent route specifications now support IAP-protected file content while continuing to reject service-port options.

## [0.58.0]
- Stability

## [0.57.2]
- Stability

## [0.57.1]
- Added optional ETag matching to TypeScript file uploads, including validation that the ETag is non-empty.

## [0.57.0]
- Files uploads now accept an optional `ifMatch` ETag for conditional replacement; use `stat()` to read the current ETag.
- Added TypeScript support for registering existing external Lance datasets as read-only room tables without transferring credentials.

## [0.56.2]
- Breaking change: the TypeScript effective-access method now requires a roles array and sends roles separately from capability relations.

## [0.56.1]
- Stability

## [0.56.0]
- Stability

## [0.55.2]
- Added independently placeable agent-thread submit buttons and customizable composer action buttons, including custom icons, labels, ARIA text, styles, and layout slots while retaining existing defaults.
- Added agent-feed composition APIs for rendering application-owned content after feed items or before the oldest item, and for accessing visible feed state in chronological order.
- Added optional status-indicator suppression, external active-turn interruption controls, and submission-started/submission-failed callbacks.
- Stabilized virtualized chat scrolling across dynamic resizing, history loading, user scrolling, and bottom-following behavior.
- Improved client-tool request correlation so duplicate and replayed requests retain the correct lifecycle and execution status.
- Updated bundled synchronization redo handling to accept valid remote map changes.

## [0.55.1]
- Added SQLite replication modes and settings, create-time replication options, database-settings retrieval and updates, and explicit database flushing.

## [0.55.0]
- Added SQLite replication mode, flush interval, database settings, and explicit flush APIs.
- Stability

## [0.54.2]
- Stability

## [0.54.1]
- Stability

## [0.54.0]
- Stability

## [Unreleased]
- Added room-authorization token providers for reconnects and preserved issuer HTTP status diagnostics.
- Files uploads now accept an optional `ifMatch` ETag for conditional replacement; use `stat()` to read the current ETag.
- Added `RoomClient.withAnonymous` with persistent anonymous sessions and fresh credentials on reconnect. Existing WebSocket clients now accept token providers.
- WebSocket download URL creation now requires both read and explicit presign permission. Legacy storage grants do not delegate public URLs; use authenticated downloads or an explicit file policy. OAuth participant tokens retain file-action scopes and IAM path exclusions.
- Participant storage grants now carry typed file policies, with separate actions, excluded subtrees, ordered read-only rules, and path-component matching. Policies survive signed-token round trips.
- Added discovered room/managed-agent file clients through `Meshagent.files`, including streaming transfers, cancellation, pagination, metadata, permissions, copy/move, directories, deletion and presign requests. File clients share the parent transport and current token provider; typed file IAM roles and path policies are available.
- Added SQLite `executeSqlBatch` with typed commands, atomic ordered execution, and mixed statement/query results.
- Added project-scoped profile reads and writes, `project`/`user`/`merged` views, and typed inheritance fields. Project user listings default to merged profiles.
- Added sysadmin global user search, profile reads, and profile updates.
- Added user profile metadata and string annotations to project-member models, plus `metadata`, `annotations`, and `projectId` options on `updateUserProfile`. Omitted fields are preserved; supplied maps replace their previous contents.
- Added `user_profile_editor` to project role types and parsing. Project owners and admins inherit project profile editing; ordinary users can edit their own global names and metadata.
- Managed Agent routes can publish public or IAP-protected file paths. A signed-in browser can reuse its IAP cookie at `/.well-known/meshagent/agent/connect`.

## [0.53.5]
- Added typed project and global profile models, project/user/merged views, project-local updates with inheritance, and sysadmin user search and profile administration.
- Project member listings now default to merged profiles, with metadata and annotations included.
- Project profile updates require `user_profile_editor`; global profile access is self-only and global annotations require sysadmin APIs.

## [0.53.4]
- Stability

## [0.53.3]
- Stability

## [0.53.2]
- Added project profile views, inheritance updates, typed profile models, and sysadmin global user search and profile administration.
- Project updates now use project-local overrides and require `user_profile_editor`; global profile access is self-only and global annotations require sysadmin APIs.

## [0.53.1]
- Stability

## [0.53.0]
- Added user profile metadata and annotations to project-member types and parsing.
- Added the `user_profile_editor` project role and support for partial profile updates with metadata, annotations, and project ID options.

## [0.52.4]
- Stability

## [0.52.3]
- Updated LLM proxy TypeScript examples for the current provider endpoints and configuration flow.
- Updated Vitest to 4.1.11 and added `@vitest/browser-playwright` 4.1.11 for browser testing.

## [0.52.2]
- Stability

## [0.52.1]
- Clarified `getRoomStatus` and `listRoomEvents` in the TypeScript client so current room allocation state is separated from historical room lifecycle events.

## [0.52.0]
- Route specs now support `notFound` and `unavailable` fallback fields in the TypeScript client types and serializers.
- Connected deploy builds no longer time out while the room remains connected, and readiness monitoring now follows replacement containers instead of failing on a restart.

## [0.51.5]
- Stability
- Route types now expose `notFound` fallback content for content routes and `unavailable` fallback content for service routes.

## [0.51.4]
- Stability

## [0.51.3]
- Stability

## [0.51.2]
- Stability

## [0.51.1]
- Stability

## [0.51.0]
- Refactored the chat UI to split input from feed, simplifying thread and dataset views and removing suggestion-driven behavior.
- Updated the JavaScript entrypoint and related tests to match the slimmer chat experience.

## [0.50.1]
- Stability

## [0.50.0]
- Chat clients now support per-turn LLM authorization providers, and websocket chat tokens are optional for `auth=none` deployments.
- The typed client gained `connectLlm`, optional access-subject IDs, service-account principals, room and service enabled flags, `llm_quota_manager`, and the `router` project settings document.
- Chat-thread constructors now take a chat client instead of requiring a room client, which is a breaking signature change for callers.
- The Tailwind chat package was updated to `tailwindcss` 4.3.3, and the chat and thread UI was refactored for more reliable optimistic streaming plus richer attachment and thread handling.

## [0.49.1]
- Stability

## [0.49.0]
- Added typed service enable/disable state with backward-compatible enabled defaults.
- Breaking: `createProject` no longer accepts inline settings; project settings are now document-based with `room_roles` support.
- Route path models now use a service-port/content-target union and support CORS, compression, index, and IAP for room-content routes.
- `RoomRole` now includes `guest`, and missing project-settings documents return `undefined`.

## [0.48.1]
- Stability
- Added typed room-content route targets with subpath, CORS, index serving, IAP, and Brotli-by-default compression options.

## [0.48.0]
- Reworked the TS/JS agent chat stack to preserve ordered threaded messages and support injected-message threads across chat clients and process handling.
- Added chat feed widgets and virtual scrolling to the React/Tailwind UI, improving large-thread performance.
- Aligned `meshagent-agents-ts` with the Dart agents implementation and refreshed the shared chat/message contracts.
- Removed the LiveKit dependency from the React package and updated shared package dependencies for the new chat stack.

## [0.47.1]
- Changed room mount discovery to return typed room/container consumers without exposing internal source paths, and added typed container mount specs to listed containers.
- Added duplex messaging stream subscriptions and replay-state alignment in the TypeScript chat clients, bringing the NodeJS SDK in line with the new streaming model.
- Reworked messaging and room client flow control so dispatch ordering, close behavior, and presence updates stay consistent under streaming loads.
- Expanded stream and presence test coverage for the new messaging behavior.

## [0.47.0]
- Improved TypeScript messaging clients so room delivery order and startup/presence behavior stay consistent.
- Moved managed-agent client routing onto the Rust tunnel path and hardened agent chat-client event handling.
- Added a `test:rust-process-e2e` entry point for the agents-ts package and expanded live chat/process-agent coverage.
- Finished aligning CLI pagination behavior across feeds, rooms, mailboxes, scheduled tasks, and shared helpers.

## [0.46.3]
- `LivekitProtocolChannel.sendData` now clones outgoing `Uint8Array` payloads before publishing, avoiding shared-buffer mutation issues.

## [0.46.2]
- Stability

## [0.46.1]
- Breaking change: `ServicesClient.list()` now returns the combined services-and-runtime-state result instead of a plain service array, matching the server response shape.

## [0.46.0]
- Stability

## [0.45.9]
- The TypeScript services client now exposes `list()` with typed `ServiceRuntimeState`, `ServiceRuntimeStatus`, and `ServicePortRuntimeState`, including per-port liveness.
- The React dev services view now shows a Ports column with readiness indicators for each exposed port.
- Breaking change: `SecretVersion.encryption_key_id` was removed from the generated TypeScript client model.

## [0.45.8]
- Stability

## [0.45.7]
- Updated JS/TS SDK dependency versions, including `typescript`, `mocha`, `esbuild`, `jose`, `ws`, `yjs`, and `apache-arrow`.

## [0.45.6]
- Aligned the JavaScript and TypeScript package set, example packages, and inter-package dependencies across the core SDK, agents, React, auth, livekit, tailwind, entrypoint, and node/TS wrappers.

## [0.45.5]
- Stability

## [0.45.4]
- Stability

## [0.45.3]
- Added `pull_secret` support for service container specs and enforced id-only secret payload validation at the client boundary.
- Added service-account `view` filtering.
- Extended service runtime parsing to surface startup errors and structured lifecycle events.

## [0.45.2]
- Added `pull_secret` support to service container specs and enforced id-only validation for secret payloads at the client boundary.
- Added `view` support to service-account listing.
- Extended service runtime parsing to surface startup errors and structured lifecycle events.
- Updated service-spec and memory-client tests to cover the new container secret and runtime fields.

## [0.45.1]
- `listServiceAccounts` now accepts a `view` option and forwards it to the service-account listing endpoint.

## [0.45.0]
- Added `pull_secret` to container specs and enforced id-only secret validation at the client boundary, breaking older named secret payloads.
- Extended service runtime state parsing to include startup errors and lifecycle events.
- Added service-spec and memory-client tests for the new container secret and runtime fields.

## [0.44.13]
- Stability

## [0.44.12]
- Added generated project support flows across the SDK CLI, including visible-room selection, deploy-room updates, and expanded template creation coverage.
- Added `predev` dependency bootstrapping to generated JavaScript, TypeScript, and React templates, and restored room-workspace install/dev scripts.
- Expanded chat and voice UI support with realtime audio output, responsive meeting updates, and fixes for room-client invocation and voice-agent handoff behavior.
- Updated third-party packages: `ws` to `^8.21.0` and added `react-virtuoso` `^4.18.7`.

## [0.44.11]
- Stability

## [0.44.10]
- Stability

## [0.44.9]
START SUMMARY OF PYTHON API CHANGES END SUMMARY OF PYTHON API CHANGES

## [0.44.8]
- Stability

## [0.44.7]
- Stability

## [0.44.6]
- Stability

## [0.44.5]
- Stability

## [0.44.4]
- `AgentMessage` now preserves arbitrary metadata in `fromJson`/`toJson`, keeping provider-specific payloads such as encrypted reasoning content intact across round-trips.

## [0.44.3]
- Stability

## [0.44.2]
- Messaging chat clients now listen for participant add/remove and room status changes, emit accurate connected/disconnected/reconnecting/reconnected transitions, and reopen open thread sessions after reconnect.
- Sending agent messages can now skip waiting for an available participant when the caller opts into offline delivery.
- Thread storage now reissues watch and list requests after reconnect so watched thread state comes back automatically.
- Successful tool-call completions no longer create transient tool-call status entries, reducing status noise in threaded chat views.

## [0.44.1]
- Stability

## [0.44.0]
- TypeScript agent clients now support thread watch/unwatch, multiple thread storages, and richer start-thread payloads, including tool-choice metadata.
- Chat sessions now preserve event timestamps, reset replay state correctly, and handle more agent message types such as tool-call progress, secret requests, model changes, interrupts, and usage updates.
- Tailwind chat UI now tracks thread status, reasoning traces, shell output, file attachments, and improved file preview behavior for streamed agent content.

## [0.43.4]
- TypeScript agent messages and events now carry `created_at`, parse it on input, and preserve it when streamed deltas are merged.
- Messaging chat clients now accept thread lifecycle events without a participant ID and carry room message timestamps into session events for more accurate live synchronization.
- Live chat test coverage expanded for thread creation, acknowledgements, steer/interrupt flows, and client tool request handling.
- The workspace app template was rebranded from the meeting app naming and its deploy tag was updated accordingly.

## [0.43.3]
- Stability

## [0.43.2]
- Introduced `@meshagent/meshagent-livekit` as a standalone TypeScript helper package, with `livekit-client ^2.15.5`.
- Reworked `@meshagent/meshagent-agents` packaging for dual ESM/CommonJS/browser resolution, including `.js` specifiers, module-scoped `src/`, and an ESM-default export.
- Added `meshagent-node-ts`, a room websocket proxy helper for local Node.js development servers, with build output for both ESM and CommonJS consumers.

## [0.43.1]
- Moved LiveKit helpers into a new `@meshagent/meshagent-livekit` package, which now owns `livekit-client ^2.15.5` and changes the import surface for consumers.
- Expanded the TypeScript SDK for multi-backend agent chat and process support, including richer agent messages and IAP room websocket handling.
- Added the new `@meshagent/meshagent-node-ts` package and updated the entrypoint/runtime helpers used by Node consumers.
- Updated the React and Tailwind meeting/chat helpers to render audio tracks and support the new room and workspace flows.

## [0.43.0]
- Split LiveKit helpers into `@meshagent/meshagent-livekit-ts` and added `@meshagent/meshagent-node` for room websocket proxying and room-connect helpers.
- Updated `meshagent-ts` exports for ESM-aware resolution, moved LiveKit out of the core package, and added `RoomClient.withIAP()` and `WebSocketClientProtocol.withIAP()` for the new room-connect flow.
- Room websocket auth now uses bearer headers on Node and `meshagent-room.` subprotocol tokens in the browser, and the agents/thread APIs now carry backend metadata and attachment-aware prompts.
- React/auth/dev/tailwind packages now publish CJS main entries alongside ESM builds, and the new LiveKit package depends on `livekit-client@^2.15.5`.

## [0.42.2]
- Moved TypeScript LiveKit helpers into the new `@meshagent/meshagent-livekit` package so the core TypeScript SDK no longer depends on `livekit-client`.
- Added `ContainerExitStatus`, `RoomContainerStats`, and published build image metadata to the TypeScript container client models.
- Added `waitForExitStatus` while keeping `waitForExit` as the exit-code convenience wrapper.
- Container list parsing now preserves image IDs, runtime stats, and exit-status metadata from API responses.

## [0.42.1]
- Stability

## [0.42.0]
- Added project lookup by key.
- Container and room APIs now return structured `containerPort`/`hostPort` entries instead of integer port lists, which is a breaking response-shape change.
- `ContainerSpec`, `PortSpec`, and `RoutePathSpec` now support `template`, `host_port`, and `stripPrefix`, and room service URL resolution uses `host_port` when available.
- `createRoom` now serializes typed permissions, and container creation now accepts a `template` option.

## [0.41.10]
- Stability

## [0.41.9]
- Stability

## [0.41.8]
- Stability

## [0.41.7]
- Stability

## [0.41.6]
- Added convenience dataset helpers and toolkit-config support to the TypeScript SDK, expanding room- and dataset-aware workflows.
- Extended the TypeScript storage client download URL API with an optional `download` flag so callers can request attachment-style links.
- Updated the TypeScript agent/chat packages to support room shell and room storage toolkits with richer threaded chat behavior.
- Improved Powerboards meetings with meeting previews, camera-grid handling, and video-chat collapse fixes.
- Added syntax-highlighted file previews to the React UI, including `react-syntax-highlighter@^16.1.1` and `@types/react-syntax-highlighter@^15.5.13`.

## [0.41.5]
- Stability

## [0.41.4]
- Stability

## [0.41.3]
- Stability

## [0.41.2]
- The default TypeScript chatbot template now runs as a standalone HTTP app with `/health` and `/api/chat`, supports public deployment metadata, and no longer depends on the runtime `@meshagent/meshagent` package.
- Added a new Anthropic chatbot template that talks to the room Anthropic proxy.
- Generated template dependencies now target `@types/node` 22.10.0, `tsx` 4.20.0, `@vercel/ncc` 0.38.3, and `typescript` 5.8.0.

## [0.41.1]
- TypeScript feed subscription requests and responses now carry an optional `filename_datetime_format`.
- The chatbot UI template now builds and runs as a standalone Next.js app, deploys as a private websocket-enabled service with the `/messages` port, keeps messages pinned to the bottom, and updates Next.js to `16.2.6`.

## [0.41.0]
- Added spec-based route models and route CRUD/listing APIs, including room and agent routes, with legacy-payload compatibility.
- Managed-agent toolkit descriptions were simplified to omit `thumbnailUrl` and `pricing`.
- Breaking change: consumers that read the old toolkit metadata fields need to update to the new shape.

## [0.40.3]
- TypeScript client now supports route-spec CRUD/listing for room-backed and agent-backed routes.
- Toolkit serialization was slimmed down by removing `thumbnailUrl` and `pricing` from toolkit and tool payloads, so consumers must no longer rely on those fields.

## [0.40.2]
- Stability

## [0.40.1]
- Stability

## [0.40.0]
- Enabled websocket compression for Node protocol connections while preserving the browser path.
- Aligned the JS and TS protocol surface with realtime model selection and output-modality negotiation.
- Refreshed the generated Node entrypoint to match the updated realtime protocol flow.

## [0.39.9]
- Added streaming `watchTable` support to the TypeScript DatasetsClient to receive dataset table change events with versioning metadata.

## [0.39.8]
- TypeScript API: `RoomContainer` now includes a required `ports: number[]` field (and validation) in container listings
- TypeScript API: `ContainerSpec` now supports optional fields `private`, `on_demand`, and `writable_root_fs`
- React developer-console package: refactored view switching to use strongly-typed tab configs and reorganized the console UI into grouped primary/resource/terminal tab groups
- React developer-console package: updated console layouts to wire the developer terminal/container/image/logs/metrics/traces panes into the new tab/view structure
- Build tooling: developer-console package `build:types` now runs declaration-path rewrite as part of type generation

## [0.39.7]
- Updated Meshagent JS/TS package manifests so inter-package dependencies are aligned to the new Meshagent version (`@meshagent/*` packages now depend on the updated `^0.39.6` versions).

## [0.39.6]
- Chat thread message sending now supports an “agent messages” mode: it selects participants that advertise agent-message support and sends `agent-message` payloads using `meshagent.agent.turn.start` / `meshagent.agent.turn.steer` types (including turn/thread scoping), with Promise-based sending and cancellation when recipients never materialize.
- Chat UI/logic now determines the correct outbound message type (chat vs steer) and turn context from thread status, and passes that into message sending.
- DatasetsClient now adds strongly typed `importFromStorage` and `exportToStorage` APIs with dataset storage format + import mode options, optional `namespace`/`branch` scoping, and `batch_size` support that is omitted when unset.
- Unit tests were updated to verify the new import/export request payload shapes and defaults.

## [0.39.5]
- Stability

## [0.39.4]
- Updated the Node/TS React dev package dependency graph to the newer `@meshagent/meshagent` and `@meshagent/meshagent-react` versions (`^0.38.4`) and upgraded supporting UI dependencies (including `shadcn` `^4.5.0`, `radix-ui` `^1.4.3`, and `lucide-react` `^0.525.0`).
- Updated build tooling in the React dev package (new `build:js` / `build:types` scripts using TS configs) to match the updated packaging workflow.
- Added a new shadcn/radix-based Tabs component for the developer console UI.
- Added/updated React hooks for terminal/developer-console functionality, including a WASM web terminal integration hook.
- ESM/CJS compatibility improvements in the TS SDK bundle/entrypoint, and updated TypeScript client service-spec serialization to omit `id` when creating services.

## [0.39.3]
- Stability

## [0.39.2]
- Aligned NodeJS/TypeScript SDK package versions and intra-SDK dependency references to `0.39.1` (from `0.39.0`), including updates to the `meshagent-docs` TypeScript example package.

## [0.39.1]
- Added `*Page` interfaces and new `Meshagent` TypeScript methods for paged listing (e.g., `getUsersInProjectPage`, `listMailboxesPage`, `listFeedsPage`, `listRoutesPage`, `listUniqueUsersWithGrantsPage`, `listOAuthClientsPage`, etc.) returning `{ items, total }`-style page payloads.
- Updated existing list methods to accept `count`/`offset`/`filter` options and to default to paged fetching (default page-size behavior updated).
- Improved payload parsing/validation for mailboxes (including mapping `room_id` into the Dart/JS-facing `roomId` shape).

## [0.39.0]
- Expanded TypeScript datasets client support for dataset index management (index configuration/remapping and index metadata).
- Added TypeScript datasets SQL cancellation API with typed cancel status/results.
- Applied “database” -> “datasets” terminology and toolkit/client updates across Node SDK clients (breaking for prior database-named usage).
- Updated Node SDK/client surfaces for improved LLM proxy “pipes”, custom LLM usage tracking, and pricing/usage reporting (including gpt-5.5 pricing).
- Updated a Node example dependency: `uuid` bumped to `^14.0.0` (from `^11.1.0`).

## [0.38.4]
- Stability

## [0.38.3]
- Breaking: TypeScript container image summaries now use `references`/`preferredRef` and metadata fields (timestamps/media type), and `inspectImage` returns manifests/layers/content size; `tags`/`size` are removed.
- `getUsage` now supports filters for users, room, provider, model, and usage type.
- Room connection and errors improved: `RoomServerException` now carries `statusCode` and `retryable`, and `RoomClient` can route OAuth/secret requests via handler options.
- React hooks add robust connection retry/backoff, new authorization helpers, and optional secret/OAuth handlers; document connection now supports schema/initial JSON and improved cleanup.
- New Livekit support (client + protocol channel) and room participant hook; hosted toolkits are now shared per room to avoid duplicate starts.
- Breaking: `meshagent-react` no longer exports the legacy chat and file-upload modules.
- Tailwind chat UI is rebuilt with multi-thread support, new thread creation via agent tools, and file attachment utilities, with new exports for thread and conversation helpers.

## [0.38.2]
- Stability

## [0.38.1]
- Updated the TypeScript HTML schema example to use `SimpleValue.string` for value properties.
- Removed the JavaScript and TypeScript schema registry example scripts as part of the example refresh.

## [0.38.0]
- Stability

## [0.37.2]
- Stability

## [0.37.1]
- Added `useAuth` to the React auth package to handle OAuth redirect/callback, token refresh, and profile loading without React Query, plus a `useEnsureLogin` compatibility wrapper.
- React auth `useMAuthResponse` now deduplicates token exchanges per callback parameters to avoid repeated exchanges on re-renders.
- Breaking: React auth no longer exports React Query `QueryClient` or `QueryClientProvider`.
- Breaking: `useLoginScope` now delegates to `useAuth` and defaults the OAuth scope to `email`.
- Breaking: the `staticAuthorization` helper was removed from the React room connection utilities.
- React dev terminal hooks now return `RefObject`-typed `containerRef` values for stronger typing.
- Meshagent TS client now normalizes binary request bodies for fetch and includes TypeScript declarations for runtime entrypoint functions.

## [0.37.0]
- Breaking: Datasets client now supports `json`, `uuid`, `list`, and `struct` types with typed wrappers (DatasetJson/DatasetStruct/DatasetExpression/DatasetDate/DatasetUuid); list/struct values must be wrapped and update now takes `values` only.
- Breaking: Containers build now streams build contexts (start/data chunks) with `mountPath`/`chunks` and removes `start_build`.
- Breaking: Toolkit/hosting refactor replaces RemoteToolkit with startHostedToolkit/HostedToolkit, removes ToolkitConfiguration and `supports_context`, and updates React/Tailwind helpers to start hosted toolkits.
- Participant tokens now include LLM grants and richer grant serialization (including allowed toolkits and extra payload preservation), and schema helpers add `json`/`uuid` data types.
- The JS SDK now exports its version constant for client-side visibility.

## [0.36.3]
- Storage client now supports move operations and emits file moved events.
- Secrets client now supports existence checks.
- Project user add calls now omit permission fields unless explicitly set.
- Updated JS toolchain dependencies: esbuild 0.28.0, jest 30.3.0, mocha 12.0.0-beta-9.2, @tailwindcss/vite 4.2.2, @vitejs/plugin-react 6.0.1, vite 8.0.7.

## [0.36.2]
- Breaking: Removed share-connect API from the TypeScript client (`connectShare` / RoomShareConnectionInfo).
- OAuth helpers now default requested scope to `profile` (TS auth + React auth).

## [0.36.1]
- Stability

## [0.36.0]
- Added container config mounts and agent email/heartbeat settings with typed prompt content (text/file) to TypeScript service specs.
- Breaking: container API key provisioning was removed from container specs.

## [0.35.8]
- `ensureLogin` now uses the current page as the OAuth callback (no stored marker/URL), strips OAuth query params on return, and refreshes the current user profile when already logged in.
- JavaScript/TypeScript storage download examples now use storage upload and decode bytes, and the docs example build ignores generated JS artifacts alongside TypeScript sources.

## [0.35.7]
- Added container build lifecycle and image management in the TS SDK (start/build returning build IDs, list/cancel/delete builds, build logs, load/save/push/delete images) plus exec stderr streams and stricter status decoding.
- Breaking: container build APIs now return build IDs and `stop` defaults to non-forced.
- Added database namespace support and new operations (count, inspect, restore/checkout, listVersions with metadata) plus typed indexes and search offset.
- Added secrets client overhaul: OAuth/secret request handlers, offline OAuth tokens, request/provide/reject secret flows, and flexible get/set secret by id/type/name.
- Added storage enhancements: `stat`, upload MIME inference, storage entries include created/updated timestamps, and file updated/deleted events now include participant IDs.
- Breaking: messaging stream APIs removed; messaging now uses queued sends with start/stop, and RoomClient starts messaging automatically.

## [0.35.6]
- New `@meshagent/meshagent-ts-auth` package provides framework-agnostic OAuth/PKCE login, token storage/refresh, and access-token providers.
- New `@meshagent/meshagent-react-dev` package adds developer console hooks for logs, terminal sessions, and webterm/ghostty integrations.
- Breaking: `@meshagent/meshagent-react-auth` now builds on `@meshagent/meshagent-ts-auth` and React Query; built-in auth primitives and the LoginScope component were removed in favor of hook-based APIs.
- TypeScript storage uploads now honor server-provided `chunk_size` pull headers for adaptive chunking.
- Async-iterable subscriptions in the React package now call iterator `return()` on unsubscribe to clean up resources.
- Dependency updates: `react`/`react-dom` ^19.1.8, `@tanstack/react-query`/`@tanstack/react-query-devtools` ^5.95.2, `ghostty-web` ^0.4.0, `wasm-webterm` (GitHub), `jest` ^30.3.0, `@types/jest` ^30.0.0, `ts-jest` ^29.4.6, `esbuild` ^0.25.0, `@types/react` ^19.1.8, `@types/react-dom` ^19.1.8.

## [0.35.5]
- Stability

## [0.35.4]
- Stability

## [0.35.3]
- Stability

## [0.35.2]
- Stability

## [0.35.1]
- Stability

## [0.35.0]
- TypeScript client adds managed secret models with project/room CRUD using base64 payloads, plus external OAuth registration CRUD for project and room scopes; legacy secret helpers now resolve managed secret data.
- Memory client expanded with typed entities/relationships/datasets and operations for inspect/query/upsert/ingest/recall/delete/optimize, including decoding of row-encoded results and binary values.
- Base64 helpers now work across Node and browser runtimes for secret and memory payloads.

## [0.34.0]
- Stability

## [0.33.3]
- Stability

## [0.33.2]
- Stability

## [0.33.1]
- Stability

## [0.33.0]
- Stability

## [0.32.0]
- Stability

## [0.31.4]
- Stability

## [0.31.3]
- Stability

## [0.31.2]
- Stability

## [0.31.1]
- Stability

## [0.31.0]
- Stability

## [0.30.1]
- Stability

## [0.30.0]
- Breaking: tool invocation now uses toolkit-based `room.invoke`/`room.*` events with streaming tool-call chunks, and `RemoteToolkit` registration follows the new room-scoped protocol.
- Added a Containers client with image listing/pulling, container lifecycle operations, and exec/log streaming.
- Storage client replaced handle-based writes with streaming upload/download, download URLs, and size metadata.
- Datasets and Sync clients now stream inserts/queries/search and sync updates with typed value handling; messaging/queues/developer clients updated to toolkit invocation.

## [0.29.4]
- Stability

## [0.29.3]
- Stability

## [0.29.2]
- Stability

## [0.29.1]
- Stability

## [0.29.0]
- Stability

## [0.28.16]
- Stability

## [0.28.15]
- Stability

## [0.28.14]
- Stability

## [0.28.13]
- Stability

## [0.28.12]
- Stability

## [0.28.11]
- Stability

## [0.28.10]
- Stability

## [0.28.9]
- Stability

## [0.28.8]
- Stability

## [0.28.7]
- Stability

## [0.28.6]
- Stability

## [0.28.5]
- Stability

## [0.28.4]
- Stability

## [0.28.3]
- Stability

## [0.28.2]
- Stability

## [0.28.1]
- Stability

## [0.28.0]
- BREAKING: AgentChatContext and TaskContext were removed from the TypeScript agent API, and RemoteTaskRunner.ask now accepts only argument payloads.

## [0.27.2]
- Stability

## [0.27.1]
- Stability

## [0.27.0]
- No Node.js/TypeScript source changes were introduced in this range; updates are dependency-focused.
- Updated third-party Node dev dependency `mocha` from `^11.1.0` to `^11.3.0` across SDK packages.
- Updated npm lockfile dependency resolution, including `yjs` to `13.6.29` and aligned Mocha transitives (`diff`, `minimatch`, `workerpool`).

## [0.26.0]
- Stability

## [0.25.9]
- Stability

## [0.25.8]
- Stability

## [0.25.7]
- Stability

## [0.25.6]
- Stability

## [0.25.5]
- Stability

## [0.25.4]
- Stability

## [0.25.3]
- Stability

## [0.25.2]
- Stability

## [0.25.1]
- Stability

## [0.25.0]
- Added SQL query support with TableRef and typed params in the database client.
- Added a SecretsClient on RoomClient (set/get/list/delete, including `for_identity` support).
- Exported the secrets client from the package entrypoint.

## [0.24.5]
- Stability

## [0.24.4]
- Stability

## [0.24.3]
- Stability

## [0.24.2]
- Stability

## [0.24.1]
- Stability

## [0.24.0]
- Breaking: removed `AgentsClient.ask` and `listAgents` from the TypeScript SDK.
- Breaking: renamed `AgentCallContext` to `TaskContext` and removed RemoteTaskRunner agent ask handler registration.

## [0.23.0]
- Stability

## [0.22.2]
- Stability

## [0.22.1]
- Stability

## [0.22.0]
- JS/TS entrypoints now use base-64 encode/decode helpers instead of browser btoa/atob for Node compatibility.

## [0.21.0]
- Stability

## [0.20.6]
- Stability

## [0.20.5]
- Stability

## [0.20.4]
- Stability

## [0.20.3]
- Stability

## [0.20.2]
- Stability

## [0.20.1]
- Stability

## [0.20.0]
- Breaking: mailbox create/update APIs now require an `isPublic` parameter and send it as `public` in requests

## [0.19.5]
- Stability

## [0.19.4]
- Stability

## [0.19.3]
- Stability

## [0.19.2]
- Add boolean data type support in TypeScript schema types.

## [0.19.1]
- Stability

## [0.19.0]
- Stability

## [0.18.2]
- Stability

## [0.18.1]
- Stability

## [0.18.0]
- yjs dependency updated from `^13.6.28` to `^13.6.29`
- Updated Yjs transaction cleanup behavior to reduce noisy logging and improve cleanup sequencing

## [0.17.1]
- Stability

## [0.17.0]
- Updated `yjs` dependency from `^13.6.7` to `^13.6.28`
- Prevented “maximum call stack size exceeded” when encoding large document state/state vectors by switching to chunked base64 conversion in the entrypoint
- Breaking: removed `AgentDescription.requires` from the TypeScript agent client model/serialization
- Updated the Dart/Flutter entrypoint build target to output the bundled JS into the Flutter package

## [0.16.0]
- Stability

## [0.15.0]
- Updated the bundled Luau WASM JavaScript bindings to support per-script environments (`envIndex`) and expose additional Lua operations (metatable/fenv and stack removal).

## [0.14.0]
- Breaking change: updated Luau WASM JS bindings, including renaming the script load/compile export (`_riveLuaCompileAndRegisterScript` → `__luau_load`) and adjusting its signature

## [0.13.0]
- Updated the Luau WebAssembly JavaScript bindings to expose additional Lua table operations (create/set/get), aligning web runtime behavior with native/FFI capabilities

## [0.12.0]
- Expose Luau buffer APIs in the web WASM JavaScript bindings (newbuffer, buffer length, copy-in/copy-out, and primitive read/write helpers) to enable binary data transfer

## [0.11.0]
- Stability

## [0.10.1]
- Stability

## [0.10.0]
- Stability

## [0.9.3]
- Stability

## [0.9.2]
- Stability

## [0.9.1]
- Stability

## [0.9.0]
- Stability

## [0.8.4]
- Stability

## [0.8.3]
- Stability

## [0.8.2]
- Stability

## [0.8.1]
- Stability

## [0.8.0]
- Stability

## [0.7.1]
- Stability
