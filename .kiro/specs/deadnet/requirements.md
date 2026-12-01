# Requirements Document

## Introduction

DEADNET is an offline-first emergency communication platform for communities that need to exchange messages and emergency alerts over a local network when internet connectivity is unavailable. The application consists of a React frontend, a Node.js/Express backend with Socket.IO, client-side IndexedDB persistence, and server-side SQLite persistence. The MVP must run entirely on a reachable local server with no internet access, external AI APIs, or paid services.

The application is an **experimental prototype** and shall not be presented as a certified emergency communication system. Simulated multi-hop routing shall be clearly distinguished from real physical device connections, and simulated behavior shall never be represented as an actual mesh network.

This document defines functional and non-functional requirements, acceptance criteria in EARS syntax, and correctness properties for property-based testing covering message deduplication, routing, disconnected nodes, message synchronization, acknowledgement handling, and emergency alert ordering.

### Priority Levels

Each requirement is tagged with a priority:

- **P0** — MVP-critical: device registration and authentication, dashboard, LAN messaging, SOS broadcasts, persistent storage, offline queuing, synchronization, responsive UI, network visualization, and the resilience simulator, together with mandatory documentation, core automated tests, deployment, and hackathon submission requirements.
- **P1** — Post-MVP: emergency classification, PWA enhancements, automated hooks, expanded testing, and additional interface refinements.
- **P2** — Optional: WebRTC, Ollama integration, and other enhancements.

### Deployment Scenarios

DEADNET supports two deployment modes, both mandatory:

- **Local LAN Mode**: the Backend runs on a machine reachable on the local network; Devices communicate genuinely over the LAN without internet.
- **Hosted Demonstration Mode**: the Backend runs on an internet-reachable host for hackathon judges; the interface clearly distinguishes genuine device communication from simulated functionality in this mode.

## Glossary

- **DEADNET**: The complete offline-first emergency communication application, comprising the Frontend, Backend, and Shared packages.
- **Frontend**: The React/TypeScript/Vite single-page application served by the Backend.
- **Backend**: The Node.js/Express server with Socket.IO that serves the Frontend and brokers real-time communication.
- **Shared**: The TypeScript package containing types, validation schemas, and message-deduplication, routing, and synchronization logic shared by Frontend and Backend.
- **Client**: A web browser running the Frontend, connected to the Backend over the local network.
- **Backend Instance**: A single Backend deployment identified by its origin (protocol, host, and port). Stored identities and message history are scoped to a Backend Instance.
- **Device**: A registered Client identified by a username and a unique Device Identifier, authenticated by a Device Authentication Token.
- **Device Identifier**: A persistent, unique, non-secret identifier generated on first registration and stored in the Client's IndexedDB, scoped to a Backend Instance.
- **Device Authentication Token**: A persistent, cryptographically random secret issued by the Backend at registration and presented on every reconnection; the Backend rejects connections presenting an invalid or unknown token.
- **Initial Registration**: The first-time flow in which a Device is created: username submission, Device Identifier generation, token issuance, and identity persistence.
- **Authenticated Reconnection**: The flow in which a returning Device presents its stored Device Identifier and Device Authentication Token to resume its identity without re-registering.
- **Channel**: A public communication room that any registered Device may join and exchange Messages in.
- **Stream Identifier**: The canonical string that identifies every stream: `channel:{channelId}`, `dm:{sortedDeviceIdA}:{sortedDeviceIdB}` (the two Device Identifiers lexicographically sorted), or `sos:global`. All persistence, Synchronization Cursors, and Synchronization requests are keyed by the Stream Identifier.
- **Direct Message**: A Message addressed to exactly one target Device, readable only by the sender and the target Device.
- **Message**: A unit of communication carrying a unique Message Identifier, sender Device Identifier, recipient scope (Channel, Direct Message, or Broadcast), content, and a client-side timestamp used only for display.
- **Message Identifier**: A unique identifier assigned to each Message at creation, used for deduplication and idempotent submission.
- **SOS Broadcast**: An emergency Message with a Severity Level, distributed to all Devices.
- **Severity Level**: One of the ordered emergency classes: `info`, `warning`, `critical`, `life-threatening`. The class `unknown` is not a Severity Level but a classification outcome indicating that a report requires human review.
- **Topology Graph**: The React Flow visualization showing real connected Devices and, separately, Simulated Nodes.
- **Simulated Node**: A virtual node in the Survival Simulator that represents a hypothetical network participant, visually and semantically distinct from real Devices.
- **Survival Simulator**: The interactive network resilience simulator demonstrating multi-hop routing, disconnected nodes, alternative routes, and message delivery on Simulated Nodes.
- **Network**: The local area network over which the Backend is reachable; DEADNET requires no internet connectivity in Local LAN Mode.
- **Outbox**: The per-Client queue in IndexedDB in which every outgoing Message is persisted with Message Status `queued` before any transmission attempt, whether or not the Backend is reachable; a Message is removed from the Outbox only after the Backend durably acknowledges persisting it, and the Outbox is flushed in original composition order.
- **Pending Recipient Acknowledgement**: A Recipient Acknowledgement persisted in IndexedDB before transmission and retried on every reconnection until the Backend confirms it; repeated transmissions are permitted and the Backend applies the update idempotently.
- **Deduplication**: The process of ensuring a Message with a given Message Identifier is processed, stored, and rendered at most once per recipient.
- **Message Status**: One of `queued`, `sent`, `delivered`, `failed`, `simulated`, indicating the lifecycle state of a Message, always visible to the user.
- **Queued**: The Message is stored locally and awaits Backend reachability.
- **Sent**: The Backend has acknowledged persisting the Message.
- **Delivered**: The intended recipient has acknowledged receiving the Message.
- **Failed**: The Message was rejected or could not be submitted after the retry policy.
- **Simulated**: The Message was generated inside the Survival Simulator and does not correspond to a real transmission.
- **Delivery Record**: A per-recipient record, stored in SQLite, tracking for each Message and each intended recipient whether the Recipient Acknowledgement has been received.
- **Recipient Acknowledgement**: A durable confirmation sent by the recipient Frontend to the Backend after a Message or SOS Broadcast has been persisted locally in IndexedDB.
- **Sequence Number**: A monotonic, gapless integer assigned by the Backend within the stream identified by the Stream Identifier at persistence time; the pair of Stream Identifier and Sequence Number is unique and enforced by a database constraint.
- **Synchronization Cursor**: The highest Sequence Number n in a stream such that every Sequence Number from 1 to n is durably present in the Device's IndexedDB (contiguous cursor); stored per Stream Identifier and sent to the Backend on reconnection to request subsequent Messages.
- **Server Sequence Watermark**: The per-stream highest assigned Sequence Number captured by the Backend when a Synchronization request begins; the Synchronization response is bounded by the Server Sequence Watermark, and Messages arriving after it are delivered as live events.
- **History Baseline**: The bounded recent history window the Backend serves when a Device joins a Channel for which it holds no Synchronization Cursor, together with the stream's current Server Sequence Watermark.
- **Synchronization**: The process by which a reconnecting Client receives all Messages published after its Synchronization Cursors, without duplicates, by Sequence Number ranges rather than timestamps.
- **Deterministic Classifier**: The offline, rule-based fallback classifier that assigns advisory Severity Levels and categories to Emergency Reports.
- **Emergency Report**: A free-text report submitted by a Device, classified into an advisory Severity Level and category by the Deterministic Classifier or the optional Local AI, subject to manual override.
- **Manual Override**: A user-initiated assignment of a Severity Level to an SOS Broadcast or Emergency Report that takes precedence over any classification and is never automatically downgraded.
- **Local AI**: An optional Ollama integration running on the local network; when absent, the Deterministic Classifier handles classification.
- **Rate Limiter**: The Backend component that bounds the frequency of registration, messaging, and SOS events per Device and per origin.
- **Safe Rendering**: The display of all user-generated content as text, so that content is never interpreted as executable HTML or script.
- **Service Worker**: An optional browser background script registered by the Frontend that caches frontend assets and enables offline access to cached pages.
- **Web App Manifest**: The W3C web application manifest enabling PWA installation where the browser supports it.
- **Trusted-LAN Model**: The documented security model in which all participants share a trusted local network; DEADNET does not provide end-to-end encryption and this limitation is documented.
- **Experimental Prototype Label**: A persistent visual and documentation notice that DEADNET is not a certified emergency communication system.
- **Local Server Connectivity**: Reachability of the Backend over the local network, actively probed and reported independently of internet availability.
- **Internet Availability**: An informational indicator that defaults to unknown and unverified unless independently established; the Frontend performs no external network requests to verify it and never uses it to gate core functionality.

## Requirements

### Requirement 1: Emergency Operations Dashboard

**Priority:** P0

**User Story:** As a community responder, I want a live dashboard of network statistics, so that I can assess the state of my local communication network at a glance.

#### Acceptance Criteria

1. WHEN a Device loads the Overview page, THE Frontend SHALL display live network statistics including connected Device count, Channel count, Messages sent in the current session, and SOS Broadcast count.
2. WHEN the Backend connection state changes, THE Frontend SHALL update the Local Server Connectivity indicator within 1 second, using the Connected colour for the online state and the Emergency colour for the offline state.
3. WHEN a Message or SOS Broadcast is exchanged, THE Frontend SHALL update the relevant dashboard statistic within 1 second of the event.
4. THE Frontend SHALL display the Experimental Prototype Label on the Overview page.
5. THE Frontend SHALL report Local Server Connectivity and Internet Availability as separate, individually labeled indicators on the Overview page, display Internet Availability as informational with a default of unknown and unverified unless independently established, and perform no external network requests to verify Internet Availability.

### Requirement 2: Device Registration, Authentication, and Identity

**Priority:** P0

**User Story:** As a device owner, I want to register once, be remembered securely, and reuse my identity on returning devices or tabs, so that I can participate without repeated setup and without others impersonating me.

#### Acceptance Criteria

1. WHEN a Client opens DEADNET for the first time without a stored identity for the selected Backend Instance, THE Frontend SHALL present an Initial Registration form requiring a username.
2. WHEN a valid username is submitted during Initial Registration, THE Frontend SHALL generate a Device Identifier and submit the registration to the Backend.
3. WHEN the Backend accepts an Initial Registration, THE Backend SHALL issue a Device Authentication Token, persist the Device record in SQLite, and return the token to the Client.
4. WHEN the Client receives a Device Authentication Token, THE Frontend SHALL persist the username, Device Identifier, and token in IndexedDB scoped to the Backend Instance origin.
5. WHEN a returning Client has a stored identity and token for the selected Backend Instance, THE Frontend SHALL bypass the registration form and perform Authenticated Reconnection by presenting the Device Identifier and token.
6. WHEN the Backend receives an Authenticated Reconnection, THE Backend SHALL validate the token against the stored Device record and resume the Device identity on success.
7. IF a Client presents an invalid, expired, or unknown Device Authentication Token, THEN THE Backend SHALL reject the connection with an authentication error, and THE Frontend SHALL direct the user to Initial Registration.
8. WHEN a Device Identifier is presented without a matching token, THE Backend SHALL reject the connection, preventing Device impersonation.
9. WHEN a registered Device changes its username in Settings, THE Frontend SHALL send an authenticated username change to the Backend, and THE Backend SHALL verify the Device Authentication Token before applying the change without generating a new Device Identifier or token.
10. IF a Client submits an invalid username (empty, whitespace-only, or longer than 32 characters), THEN THE Frontend SHALL display a validation error and refuse to register.
11. WHEN multiple browser tabs of the same Client are open with the same identity, THE Frontend SHALL render each Message exactly once per tab and SHALL send exactly one Recipient Acknowledgement per Device per Message across all tabs.
12. WHEN the user changes the Backend address in Settings, THE Frontend SHALL select the identity and message history scoped to the new Backend Instance and SHALL present Initial Registration when no identity exists for that instance.
13. WHEN a Device Authentication Token is rejected three times consecutively for a stored identity, THE Frontend SHALL offer to discard the stored identity and restart Initial Registration.

### Requirement 3: Real-Time Messaging

**Priority:** P0

**User Story:** As a community member, I want to send and receive messages in real time on my local network, so that I can coordinate without internet access.

#### Acceptance Criteria

1. WHEN a registered Device sends a Message to a Channel, THE Backend SHALL, within one atomic SQLite transaction, assign the Sequence Number for the Message's Stream Identifier, persist the Message, and create the Delivery Records, and SHALL broadcast it to all Devices in that Channel and acknowledge `sent` status to the sender only after the transaction commits, within 500 ms under the defined test conditions of a LAN with 20 or fewer connected Devices and a payload of 1 KB or less.
2. WHEN a registered Device sends a Direct Message to another Device, THE Backend SHALL deliver the Message to the target Device if connected, and store it for delivery upon reconnection if the target is disconnected.
3. WHEN a Device receives a Message, THE Frontend SHALL render it in the conversation view with sender, timestamp, and Message Status.
4. WHEN a Device composes a Message, THE Frontend SHALL persist the Message in the Outbox with the Message Status `queued` before any transmission attempt, regardless of whether the Backend is reachable.
5. WHEN the Backend is reachable or becomes reachable again, THE Frontend SHALL flush the Outbox in original composition order, set each Message Status to `sent` on the Backend's durable persistence acknowledgement, and remove the Message from the Outbox only after that acknowledgement.
6. WHEN the Backend acknowledges persisting a Message, THE Frontend SHALL transition the sender-side Message Status from `queued` to `sent`.
7. WHEN the Backend forwards a Message to an intended recipient, THE Backend SHALL track a Delivery Record for that recipient and transition the sender-side status to `delivered` only after receiving that recipient's Recipient Acknowledgement.
8. WHEN a Message is addressed to a Channel or is a Broadcast, THE Frontend SHALL display per-recipient delivery state (delivered count versus recipient count) instead of presenting a single immediate `delivered` status.
9. WHEN a Message fails validation or is permanently rejected by the Backend, THE Backend SHALL mark the Message Status `failed` and inform the sender with a descriptive error.
10. THE Backend SHALL treat real-time broadcast as best-effort, and THE Frontend SHALL recover any missed Message through persistent history and Synchronization, so that exactly-once semantics apply to rendering per Device and are never claimed for network transmission.

### Requirement 4: Channels and Direct Messaging

**Priority:** P0

**User Story:** As a community member, I want public channels and private direct messages, so that I can communicate broadly or privately as the situation requires.

#### Acceptance Criteria

1. THE Backend SHALL provide at least one default public Channel created at startup.
2. WHEN a Device joins a Channel for which it holds no Synchronization Cursor, THE Backend SHALL deliver the Channel's History Baseline from SQLite ordered by Sequence Number together with the stream's current Server Sequence Watermark, and THE Frontend SHALL set its Synchronization Cursor to the highest contiguously received Sequence Number of that baseline, or to 0 and Synchronize from Sequence Number 1 when no baseline window is available.
3. WHEN a Device creates a Channel, THE Backend SHALL validate the channel name (non-empty, unique, maximum 64 characters) and broadcast the new Channel to all Devices.
4. WHEN a Device selects another Device in the user list, THE Frontend SHALL open a Direct Message conversation addressed to that Device.
5. WHEN a Device is not a member of a Channel, THE Backend SHALL reject Messages from that Device to that Channel with a descriptive error.

### Requirement 5: Direct Message Authorization

**Priority:** P0

**User Story:** As a device owner, I want my direct messages protected from unauthorized access, so that only my intended recipient can read them.

#### Acceptance Criteria

1. WHEN the Backend serves Direct Message history, THE Backend SHALL verify the requesting Device's Device Authentication Token and SHALL return only conversations in which the requesting Device is the sender or the target.
2. IF a Device requests the Direct Message history of two other Devices, THEN THE Backend SHALL reject the request with an authorization error.
3. WHEN the Backend routes a Direct Message, THE Backend SHALL deliver the Message only to the target Device and the sending Device.
4. WHEN the Backend receives a restricted operation (identity change, channel administration), THE Backend SHALL require a valid Device Authentication Token for the acting Device before executing the operation.

### Requirement 6: SOS Emergency Broadcasts

**Priority:** P0

**User Story:** As a community member in danger, I want to broadcast an SOS with a severity level, so that responders can prioritize my emergency.

#### Acceptance Criteria

1. WHEN a Device triggers an SOS Broadcast, THE Frontend SHALL require a Severity Level, allow the user to apply a Manual Override of the suggested severity, attach the current timestamp for display, and submit the broadcast through the explicit validated SOS submission schema before transmission.
2. WHEN the user selects a Severity Level manually, THE Frontend and THE Backend SHALL record the manual selection and SHALL apply no automatic downgrade of that Severity Level under any classification or suggestion.
3. WHEN the Backend receives an SOS Broadcast, THE Backend SHALL validate the Severity Level, persist the broadcast in SQLite, and only then acknowledge `sent` status to the sender.
4. WHEN the Backend has persisted an SOS Broadcast, THE Backend SHALL distribute the broadcast to all connected Devices within 500 ms under the defined test conditions of a LAN with 20 or fewer connected Devices.
5. WHEN a Device receives an SOS Broadcast, THE Frontend SHALL display a prominent, persistent emergency alert using the Emergency colour, with severity, sender, and timestamp, that cannot be missed in any navigation view.
6. WHILE an unacknowledged `critical` or `life-threatening` SOS Broadcast exists, THE Frontend SHALL keep the SOS Centre badge visible with an unacknowledged count.
7. WHEN a Device acknowledges an SOS Broadcast, THE Frontend SHALL record the acknowledgement locally and update the unacknowledged count.
8. IF a Device submits an SOS Broadcast whose payload fails the SOS submission schema, including an invalid Severity Level, THEN THE Backend SHALL reject the broadcast and return a descriptive error.

### Requirement 7: Persistence and Offline Queuing

**Priority:** P0

**User Story:** As a community member, I want my message history and queued messages to survive restarts and disconnections, so that I never lose communications.

#### Acceptance Criteria

1. WHEN a Device receives or sends a Message, THE Frontend SHALL persist the Message in IndexedDB with its Message Identifier, Message Status, Sequence Number, and Synchronization Cursor updates.
2. WHEN the Client reloads, THE Frontend SHALL restore conversations, Synchronization Cursors, and queued messages from IndexedDB before connecting to the Backend.
3. WHEN the Backend persists a Message, THE Backend SHALL store the Message, its Stream Identifier, Sequence Number, per-stream sequence state, and Delivery Records in SQLite.
4. WHEN the Backend restarts, THE Backend SHALL restore Channels, registered Devices, message history, per-stream sequence state keyed by Stream Identifier, and SOS broadcast history from SQLite.
5. WHILE the Backend is unreachable, THE Frontend SHALL queue composed Messages in the Outbox with Message Status `queued` and display the queued state to the user.
6. WHEN the Outbox is flushed, THE Frontend SHALL update each Message Status from `queued` to `sent` on persistence acknowledgement, to `delivered` on the intended recipient's Recipient Acknowledgement, or to `failed` on permanent rejection.
7. WHILE the Client is disconnected from the Backend, THE Frontend SHALL allow the user to read the cached message history from IndexedDB.
8. WHEN a Device must send a Recipient Acknowledgement, THE Frontend SHALL persist it as a Pending Recipient Acknowledgement in IndexedDB before transmission and SHALL retry it on every reconnection until the Backend confirms it, and THE Backend SHALL update the Delivery Records idempotently so that repeated transmissions persist at most once per Device per Message.

### Requirement 8: Reconnection and Reliable Synchronization

**Priority:** P0

**User Story:** As a community member, I want automatic reconnection and gap-free message history, so that I never miss messages or see repeats after a network interruption.

#### Acceptance Criteria

1. WHEN the Backend becomes unreachable, THE Frontend SHALL automatically attempt reconnection with backoff and keep the UI usable for composing Messages.
2. WHEN the connection is restored, THE Frontend SHALL perform Authenticated Reconnection and then perform Synchronization by sending, for each stream, the Device's stored Synchronization Cursor.
3. WHEN the Backend serves a Synchronization request, THE Backend SHALL return, only for streams the requesting Device is authorized to access, exactly the Messages with Sequence Numbers greater than the requesting Device's Synchronization Cursor and less than or equal to the Server Sequence Watermark captured when the request began.
4. WHEN the Frontend completes Synchronization, THE Frontend SHALL merge received Messages with local IndexedDB history so that no Message appears twice (Deduplication by Message Identifier).
5. WHEN the Frontend receives a Message whose Message Identifier already exists locally, THE Frontend SHALL discard the duplicate without rendering it twice and SHALL still send a Recipient Acknowledgement.
6. WHEN the Frontend durably persists a received Message and advances its Synchronization Cursor, THE Frontend SHALL send a Recipient Acknowledgement to the Backend, persisting it as a Pending Recipient Acknowledgement first and retrying it until confirmed.
7. WHEN the Backend receives a Recipient Acknowledgement, THE Backend SHALL durably record it in the recipient's Delivery Record before reporting `delivered` status to the sender.
8. WHEN a Device submits a Message whose Message Identifier is already persisted by the Backend, THE Backend SHALL validate that the authenticated sender owns the existing Message Identifier and that the payload matches the persisted record, and only then acknowledge the Message to the sender with the original Sequence Number without re-broadcasting it (idempotent submission).
9. WHEN a Device reconnects, THE Frontend SHALL subscribe to incoming SOS Broadcasts before flushing the Outbox, so that Synchronization and Outbox flushing never block incoming emergency alerts.
10. WHEN the Outbox is flushed, THE Frontend SHALL submit queued Messages in original composition order and await each persistence acknowledgement before submitting the next.
11. WHEN live Messages arrive while a Synchronization response is in flight, THE Frontend SHALL hold them in a per-stream receive buffer and merge them by Sequence Number, so that no Message arriving during Synchronization is skipped or rendered twice.
12. WHEN the Backend performs gap recovery during Synchronization, THE Backend SHALL return only Messages from streams the requesting Device is authorized to access, so that gap recovery never exposes unauthorized Messages.
13. IF a Device submits a Message Identifier that is persisted but owned by a different sender, or whose payload conflicts with the persisted record, THEN THE Backend SHALL reject the submission with a conflict error and without re-broadcasting.

**Correctness Properties (property-based tests):**

- **Deduplication**: For any multiset of Messages containing duplicates, processing them through the deduplication logic yields a set where each Message Identifier appears exactly once, and the retained instance is one of the input instances.
- **Synchronization idempotence**: Applying the Synchronization merge twice yields the same local history as applying it once: `merge(merge(history, batch), batch) == merge(history, batch)`.
- **No loss by sequence**: After Synchronization of an authorized stream, the local history contains every Message whose Sequence Number is at or below the Server Sequence Watermark captured at the start of the Synchronization, and live Messages above the watermark are delivered by the live-merge path.
- **Idempotent submission with ownership**: Submitting any already-persisted Message an arbitrary number of times, with the same authenticated sender and identical payload, results in exactly one broadcast and the original acknowledgement: `submit(submit(m)) == submit(m)`; a known Message Identifier submitted by a different sender or with a conflicting payload is always rejected.
- **Cursor monotonicity and contiguity**: For any sequence of received Messages, the Synchronization Cursor never decreases and always equals the largest n such that every Sequence Number from 1 to n is durably received; for a newly joined Channel, the Cursor is the contiguous maximum of the History Baseline.
- **Outbox order and durable removal**: For any sequence of queued Messages, flushing the Outbox delivers them in original composition order, each awaits its durable persistence acknowledgement before the next is submitted, and an entry is removed from the Outbox if and only if the Backend has durably acknowledged it.
- **Acknowledgement durability**: For any sequence of Recipient Acknowledgements, including repeats and retries after reconnection, the Backend's Delivery Records contain each acknowledgement exactly once per Device per Message, and `delivered` is reported only after durable recording.
- **Atomic sequence integrity**: For any set of concurrent Message submissions, every committed Message has a unique pair of Stream Identifier and Sequence Number, each stream's committed Sequence Numbers form a gap-free prefix from 1 to the stream's last assigned Sequence Number, and no Message is acknowledged `sent` unless its Message record, Sequence Number, and Delivery Records all committed.

### Requirement 9: Network Topology Visualization

**Priority:** P0

**User Story:** As a network coordinator, I want a live map of connected devices, so that I can see who is on the network right now.

#### Acceptance Criteria

1. WHEN the Network Map page is open, THE Frontend SHALL render a React Flow Topology Graph containing one node per connected Device, with username, Device Identifier (short form), and status colour.
2. WHEN a Device's first active socket connection opens or its last active socket connection closes, THE Backend SHALL emit the corresponding topology event, and THE Frontend SHALL update the Topology Graph within 1 second of that event; a Device with multiple concurrent socket connections is marked disconnected only after its last connection closes.
3. THE Frontend SHALL visually distinguish real Devices from Simulated Nodes using distinct node styling and an explicit legend stating that Simulated Nodes are not physical devices.
4. WHEN the Network Map page is open, THE Frontend SHALL show the local network address at which other Devices can reach the Backend.

### Requirement 10: Network Resilience Simulator

**Priority:** P0

**User Story:** As a community planner, I want to simulate node failures and multi-hop routing, so that I can demonstrate and understand network resilience without physical hardware.

#### Acceptance Criteria

1. WHEN a user adds a Simulated Node, THE Survival Simulator SHALL add a node to the simulation graph distinct from real Devices.
2. WHEN a user disconnects a Simulated Node, THE Survival Simulator SHALL recompute routes among remaining connected Simulated Nodes.
3. WHEN a user sends a simulated message between two connected Simulated Nodes, THE Survival Simulator SHALL deliver it along a computed route, animating each hop.
4. WHEN a route becomes unavailable due to disconnection, THE Survival Simulator SHALL compute an alternative route if one exists and otherwise mark the simulated message as undeliverable with Message Status `simulated`.
5. THE Survival Simulator SHALL label all simulated activity with Message Status `simulated` and shall not present simulated routing as an actual physical mesh network.

**Correctness Properties (property-based tests):**

- **Routing correctness**: For any connected simulated graph and any source/target node pair, the computed route is a valid path that starts at the source, ends at the target, and contains no repeated nodes.
- **Disconnection resilience**: For any graph and any node removal, if the source and target remain connected, a route is found; if they are disconnected, no route is returned.
- **Route validity under multi-hop**: For any computed route, every consecutive node pair in the route is connected by an edge in the graph.
- **Idempotent recomputation**: Recomputing routes on an unchanged graph yields the same routes: `route(g, a, b) == route(route_graph_refresh(g), a, b)`.

### Requirement 11: Emergency Report Classification

**Priority:** P1

**User Story:** As a community member, I want my emergency reports classified into an advisory severity and category, so that responders can triage them quickly, while I keep final control over severity.

#### Acceptance Criteria

1. WHEN a Device submits an Emergency Report, THE Backend SHALL classify it into an advisory Severity Level and a category using the Deterministic Classifier.
2. WHEN the Local AI is unavailable, THE Backend SHALL use the Deterministic Classifier without errors and without network access.
3. WHERE the Ollama Local AI is configured and reachable, THE Backend SHALL use it for classification and fall back to the Deterministic Classifier if the Local AI call fails or times out within 5 seconds.
4. WHEN an Emergency Report is classified, THE Backend SHALL return the advisory Severity Level, category, and a flag indicating whether the Deterministic Classifier or the Local AI produced the result.
5. WHEN classification is advisory, THE Frontend SHALL present the suggested Severity Level to the user as an editable suggestion prior to submission.
6. WHEN the user applies a Manual Override, THE Frontend and THE Backend SHALL record the user-selected Severity Level as authoritative and SHALL apply no automatic downgrade of it.
7. IF an Emergency Report cannot be classified, THEN THE Backend SHALL assign the classification outcome `unknown`, flag the report as requiring human review, and present it in the SOS Centre review list.
8. WHERE the Local AI produces a classification, THE Backend SHALL keep the Local AI outside the critical SOS delivery path so that SOS Broadcasts are sent, persisted, and distributed without waiting for classification.
9. WHEN classification is unavailable or fails, THE SOS delivery flow SHALL proceed unaffected.

**Correctness Properties (property-based tests):**

- **Deterministic fallback**: For any report text, classifying the same text twice with the Deterministic Classifier yields identical results.
- **Safe default**: For any input the classifier cannot handle, the result is the classification outcome `unknown` with the requires-human-review flag set.
- **Severity validity**: For any generated report text that is classifiable, the classifier output is one of the four Severity Levels.
- **Override precedence**: For any advisory classification and any user-selected Severity Level, the recorded severity equals the user-selected value.
- **SOS independence**: For any SOS Broadcast submitted while classification is disabled or failing, the SOS Broadcast is persisted and distributed.

### Requirement 12: Settings

**Priority:** P0

**User Story:** As a device owner, I want to manage my identity and network configuration, so that I can adapt DEADNET to my local environment.

#### Acceptance Criteria

1. WHEN a user opens Settings, THE Frontend SHALL display and allow editing of the username and Backend network address.
2. WHEN a user changes the Backend address, THE Frontend SHALL persist the address, load the identity and message history scoped to the new Backend Instance, and reconnect using it.
3. WHEN a user resets the device identity, THE Frontend SHALL clear the stored username, Device Identifier, Device Authentication Token, and message history for the selected Backend Instance from IndexedDB and return to Initial Registration.
4. THE Settings page SHALL display the application version and the Experimental Prototype Label.

### Requirement 13: Responsive Interface

**Priority:** P0

**User Story:** As a community member on any device, I want a responsive interface, so that I can use DEADNET from desktop or mobile.

#### Acceptance Criteria

1. THE Frontend SHALL provide navigation for Overview, Messages, SOS Centre, Network Map, Emergency Intelligence, Survival Simulator, and Settings.
2. WHEN the viewport width is 768 pixels or less, THE Frontend SHALL collapse navigation into a mobile menu.
3. WHEN the viewport width exceeds 768 pixels, THE Frontend SHALL show a persistent sidebar navigation.
4. THE Frontend SHALL apply the dark command-centre palette: background `#0B0F14`, surface `#151C26`, primary accent `#FF7849`, emergency `#EF4444`, connected `#22C55E`.

### Requirement 14: Security, Validation, and Rate Limiting

**Priority:** P0

**User Story:** As a network operator, I want inputs validated, content rendered safely, access authorized, and event rates bounded, so that the network cannot be disrupted or abused through malformed or excessive data.

#### Acceptance Criteria

1. WHEN the Backend receives any socket event or API request, THE Backend SHALL validate the payload against the Shared schemas before processing.
2. WHEN the Backend receives a Message, THE Backend SHALL enforce a maximum payload size of 4 KB per event and a maximum content length of 2000 characters.
3. IF a payload fails validation or exceeds the size limit, THEN THE Backend SHALL reject the payload with a descriptive error and shall not broadcast it.
4. WHEN the Frontend renders user-generated content, THE Frontend SHALL apply Safe Rendering, displaying all content as literal text that cannot execute as HTML or JavaScript, and preserving legitimate angle brackets in the content as visible text.
5. WHEN the Backend receives a Message with an already-persisted Message Identifier, THE Backend SHALL verify the authenticated sender's ownership of that Message Identifier and the payload's consistency with the persisted record, acknowledge matching resubmissions without re-broadcast (Deduplication and idempotent submission), and reject unauthorized identifier reuse or conflicting payloads with a conflict error.
6. WHEN the Rate Limiter receives registration events, THE Backend SHALL allow at most 10 registrations per origin per minute and reject excess with a descriptive error.
7. WHEN the Rate Limiter receives messaging events, THE Backend SHALL allow at most 60 Messages per Device per minute and reject excess with a descriptive error.
8. WHEN the Rate Limiter receives SOS events, THE Backend SHALL apply a rate limit that bounds SOS abuse (at most 10 per Device per minute) and, IF an SOS event exceeds the limit, THEN THE Backend SHALL reject it with an explicit, user-visible error rather than silently dropping it.
9. WHEN any event is rejected by the Rate Limiter, THE Frontend SHALL display the rejection and its reason to the user.
10. THE Backend SHALL not expose the Device Authentication Token or other secrets in logs or responses and SHALL keep all configuration in environment variables or local configuration files excluded from the repository.
11. THE documentation SHALL state that DEADNET does not implement end-to-end encryption and SHALL describe the Trusted-LAN Model and its limitations.

**Correctness Properties (property-based tests):**

- **Deduplication at the broker**: For any arbitrary sequence of incoming Messages, each unique Message Identifier is broadcast exactly once.
- **Safe Rendering**: For any generated message content, including content containing angle brackets and script-like fragments, the rendered output contains no executable HTML or JavaScript, preserves legitimate angle brackets as literal text, and does not exceed the configured maximum length.
- **Validation round trip**: For any generated valid Message, schema validation accepts it; for any mutated invalid Message, schema validation rejects it.
- **Authorization**: For any Device requesting Direct Message history, only conversations containing that Device as sender or target are returned.
- **Rate limiting determinism**: For any event sequence and fixed limits, the set of accepted and rejected events depends only on event timestamps and Device Identifiers, and rejected SOS events always produce a visible error.

### Requirement 15: Offline-First Operation

**Priority:** P0

**User Story:** As a community operator, I want the application fully functional on a local network, so that it works when the internet is down.

#### Acceptance Criteria

1. WHEN DEADNET is installed and running on a server reachable on the local network, THE Backend SHALL run as a single Express server process serving the production Frontend, the REST API, and the Socket.IO endpoints from one origin, with the host address, port, SQLite database path, and deployment mode configurable through environment configuration, and SHALL accept connections without internet access.
2. WHEN the Frontend loads, THE Frontend SHALL load all assets from the Backend origin without external content delivery networks or internet-hosted fonts.
3. THE application SHALL not require external AI APIs or paid services for its core functionality.
4. WHEN the Service Worker is unavailable, disabled, or fails to register, THE core LAN communication features (registration, messaging, synchronization, SOS broadcasts) SHALL remain fully functional.
5. WHEN the Backend is unreachable, THE Frontend SHALL display the offline state and the cached message history while remaining able to compose Outbox Messages.
6. THE Frontend and the Shared package SHALL generate Device Identifiers and Message Identifiers without depending exclusively on secure-context-only browser APIs, so that registration and messaging remain functional on plain-HTTP local network addresses.
7. THE core functionality of the Frontend SHALL perform no external network requests, so that no core feature depends on internet availability to operate or to report connectivity.

### Requirement 16: Progressive Web App Support

**Priority:** P1

**User Story:** As a device owner, I want to install DEADNET as an app and read cached history offline, so that I can reach it quickly and use it without connectivity.

#### Acceptance Criteria

1. WHERE the browser supports service workers, THE Frontend SHALL register a Service Worker that caches the frontend assets served by the Backend.
2. THE repository SHALL include a Web App Manifest with the DEADNET name, palette colours, and application icons.
3. WHERE the browser supports PWA installation over the served origin, THE Frontend SHALL enable installation of the application.
4. WHEN the Service Worker is active and the Client is disconnected from the Backend, THE Frontend SHALL serve the cached application shell and cached message history from IndexedDB.
5. WHEN a previously cached asset updates, THE Service Worker SHALL activate the new version only after it is fully fetched, so that a partially downloaded deployment never breaks the cached application.
6. THE documentation SHALL describe browser secure-context requirements for Service Workers and PWA installation, including the limitation that browsers may refuse service workers on plain-HTTP local network IP addresses and the accepted workarounds (localhost, HTTPS with a locally trusted certificate, or browser flags).

### Requirement 17: Testability

**Priority:** P0

**User Story:** As the developer, I want automated tests including property-based tests, so that I can verify correctness of critical logic within the hackathon deadline.

#### Acceptance Criteria

1. THE test suite SHALL run with Vitest and include property-based tests using fast-check for message deduplication, routing, disconnected nodes, message synchronization, acknowledgement handling, and emergency alert ordering.
2. WHEN the test suite runs, THE tests SHALL complete without network access.
3. THE Shared package SHALL expose deduplication, routing, synchronization, sequence-number, and acknowledgement logic as pure functions suitable for property-based testing.
4. WHEN the test suite runs in continuous integration, THE tests SHALL exit non-zero on any failure.

### Requirement 18: Emergency Alert Handling Properties

**Priority:** P0

**User Story:** As a responder, I want verifiably correct emergency alert handling, so that no SOS is lost, duplicated, or delivered out of order when the network recovers.

#### Acceptance Criteria

1. WHEN an SOS Broadcast is issued, THE Backend SHALL assign it a Sequence Number from the monotonic global SOS stream.
2. WHEN a Device receives SOS Broadcasts, THE Frontend SHALL render them ordered by Sequence Number.
3. WHEN a Device receives an SOS Broadcast, THE Frontend SHALL persist it immediately in IndexedDB before displaying it.
4. WHEN a Device reconnects, THE Frontend SHALL request all SOS Broadcasts after its SOS stream Synchronization Cursor and render any missed SOS Broadcasts.
5. WHILE persistent storage remains intact and the Device eventually reconnects, THE Frontend SHALL render each SOS Broadcast exactly once, by combining at-least-once Synchronization delivery with at-most-once Deduplication.
6. WHEN a Device's persistent storage is cleared, THE Frontend SHALL treat the Device as new and re-synchronize SOS history from the Backend rather than assuming local completeness.
7. THE documentation SHALL describe emergency delivery latency targets (500 ms distribution under the defined LAN test conditions) as measurable performance targets, and SHALL state that unconditional delivery of emergency messages cannot be guaranteed on a best-effort local network.

**Correctness Properties (property-based tests):**

- **SOS ordering**: For any set of SOS Broadcasts generated with arbitrary Sequence Numbers, sorting by Sequence Number yields a total order, and the rendered order equals the Sequence Number order.
- **SOS deduplication**: For any multiset of SOS Broadcasts with duplicates, the rendered alert list contains each SOS Message Identifier exactly once.
- **SOS validity**: For any generated SOS Broadcast, the severity field is one of the four Severity Levels accepted by the SOS submission schema and the display timestamp is present and parseable.
- **No silent loss**: For any sequence of SOS Broadcasts interrupted by disconnections, Synchronization delivers every SOS at least once, and Deduplication ensures at most once, yielding exactly-once rendering per Device when persistent storage is intact.
- **Ordering by server sequence**: For any two SOS Broadcasts A and B where the Backend assigned A a lower Sequence Number than B, A renders before B regardless of client timestamps.

### Requirement 19: Deployment and Demonstration

**Priority:** P0

**User Story:** As the hackathon presenter, I want both a genuine LAN deployment and a hosted demonstration, so that judges can evaluate real offline operation and convenient remote access.

#### Acceptance Criteria

1. WHEN DEADNET is deployed in Local LAN Mode, THE deployment SHALL run the Backend on a machine reachable on the local network and support registration, messaging, and SOS broadcasts without internet access.
2. WHEN DEADNET is deployed in Hosted Demonstration Mode, THE deployment SHALL run the Backend on an internet-reachable host behind HTTPS, which is mandatory in this mode, and expose the same feature set to judges.
3. WHEN DEADNET runs in Hosted Demonstration Mode, THE Frontend SHALL display a notice that internet connectivity is present in this mode and that Local LAN Mode is the intended offline deployment.
4. WHEN any simulated functionality (Survival Simulator, Simulated Nodes, simulated messages) is displayed, THE Frontend SHALL label it as simulated in every deployment mode.
5. THE repository SHALL include deployment instructions for both Local LAN Mode and Hosted Demonstration Mode, including environment configuration and, for Hosted Demonstration Mode, the HTTPS requirement for Service Worker and PWA support.
6. THE repository SHALL include the hackathon submission materials (demo script, feature overview, and setup instructions) as part of the mandatory deliverables.
7. THE repository SHALL build and run on Node.js 22 using npm workspaces governed by a single root `package-lock.json`, so that installation is reproducible with one lockfile.

## Non-Functional Requirements

### Requirement 20: Documentation and Licensing

**Priority:** P0

**User Story:** As an open-source user, I want complete documentation, so that I can install, run, and trust the project.

#### Acceptance Criteria

1. THE repository SHALL include an MIT license file.
2. THE repository SHALL include a README with installation, run, and test instructions for the local network setup.
3. THE repository SHALL include architecture documentation describing the Frontend, Backend, and Shared packages and their data flows.
4. THE repository SHALL include Kiro usage documentation describing the spec, steering documents, and agent hooks.
5. THE repository SHALL include the `.kiro` directory tracked by Git, including steering documents for product context, technology stack, and project structure, and SHALL create the steering documents and at least one testing hook at project start, Git-tracked from the first commit rather than postponed to the end.
6. THE documentation SHALL describe the Trusted-LAN Model, the absence of end-to-end encryption, the advisory nature of emergency classification, and the secure-context requirements for Service Workers and PWA installation on local network IP addresses.

### Requirement 21: Development Automation

**Priority:** P1

**User Story:** As the developer, I want automated quality gates, so that regressions are caught during the hackathon.

#### Acceptance Criteria

1. THE repository SHALL include agent hooks that run the test suite on relevant file saves.
2. THE repository SHALL include agent hooks that enforce code quality checks on saved source files.
3. THE repository SHALL include agent hooks that remind about documentation updates when source structure changes.

### Requirement 22: Optional Enhancements

**Priority:** P2

**User Story:** As the product owner, I want optional enhancements scoped out of the MVP, so that the MVP stays deliverable within the hackathon timeline.

#### Acceptance Criteria

1. WHERE WebRTC peer-to-peer transport is implemented, THE Frontend and Backend SHALL use it as an additional transport beneath the existing messaging, synchronization, and SOS delivery semantics.
2. WHERE the Ollama Local AI is integrated, THE Backend SHALL use it for Emergency Report classification under the constraints of Requirement 11, including advisory-only classification and the `unknown` fallback.
3. THE MVP SHALL meet all P0 requirements without WebRTC or the Local AI installed.
