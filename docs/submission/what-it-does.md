# What it does

Users register a device, exchange channel messages and private DMs, and see device delivery receipts. The server persists messages and sequence numbers in SQLite before confirming a send. Browsers store history, an ordered outbox and pending acknowledgements in IndexedDB. Reconnection fills sequence gaps, retries queued work with the original identifiers and avoids duplicate rendering.

SOS broadcasts offer info, warning, critical and life-threatening levels. Critical alerts appear globally; a person must explicitly acknowledge an alert separately from its automatic device receipt. No classifier is required or invoked.

Network Map shows real authenticated sessions through the central server. Survival Simulator is isolated: normal A→B→D→F, alternative A→C→E→F after relay failure, and an undeliverable partition. It cannot send a real emergency alert.

Internet-independent messaging requires a working local server/network and previously installed dependencies. Offline composition during server loss works in an already-open app; cold offline reload is not implemented. Hosted mode is an internet-dependent fictional-data demonstration.
