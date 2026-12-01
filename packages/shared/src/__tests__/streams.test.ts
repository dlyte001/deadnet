/** Canonical stream identifier tests (Requirements 3.1, 4.2, 18.1). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { deviceIdArb } from "./generators.js";
import {
  channelStreamId,
  dmStreamId,
  isSosStream,
  parseStreamId,
  sosStreamId,
  streamIdFor,
} from "../streams.js";

describe("canonical stream identifiers", () => {
  it("builds channel, dm and sos streams", () => {
    expect(channelStreamId("general")).toBe("channel:general");
    expect(streamIdFor("dm", ["bbb", "aaa"])).toBe("dm:aaa:bbb");
    expect(sosStreamId()).toBe("sos:global");
    expect(isSosStream("sos:global")).toBe(true);
  });

  it("DM identifiers are identical regardless of participant ordering", () => {
    fc.assert(
      fc.property(deviceIdArb, deviceIdArb, (a, b) => {
        fc.pre(a !== b);
        const ab = dmStreamId(a, b);
        const ba = dmStreamId(b, a);
        expect(ab).toBe(ba);
        expect(ab.startsWith("dm:")).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("participants in the identifier are lexicographically sorted", () => {
    fc.assert(
      fc.property(deviceIdArb, deviceIdArb, (a, b) => {
        fc.pre(a !== b);
        const id = dmStreamId(a, b);
        const ref = parseStreamId(id);
        expect(ref?.participants).toEqual([a, b].sort());
      }),
      { numRuns: 200 },
    );
  });

  it("round-trips every valid identifier through parseStreamId", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("sos:global"),
        fc.string({ minLength: 1, maxLength: 20 }).filter((s) => /^[A-Za-z0-9_-]+$/.test(s)).map((s) => `channel:${s}`),
        deviceIdArb,
        deviceIdArb,
        (sos, channel, a, b) => {
          fc.pre(a !== b);
          expect(parseStreamId(sos)?.kind).toBe("sos");
          const parsedChannel = parseStreamId(channel);
          expect(parsedChannel?.kind).toBe("channel");
          expect(parsedChannel?.channelId).toBe(channel.slice("channel:".length));
          const dm = dmStreamId(a, b);
          const parsedDm = parseStreamId(dm);
          expect(parsedDm?.kind).toBe("dm");
        },
      ),
      { numRuns: 200 },
    );
  });

  it("rejects malformed identifiers", () => {
    expect(parseStreamId("")).toBeNull();
    expect(parseStreamId("channel:")).toBeNull();
    expect(parseStreamId("dm:aaa")).toBeNull();
    expect(parseStreamId("dm:bbb:aaa")).toBeNull(); // unsorted
    expect(parseStreamId("dm::aaa")).toBeNull();
    expect(parseStreamId("bogus")).toBeNull();
    expect(parseStreamId("dm:aaa:bbb:ccc")).toBeNull();
  });
});
