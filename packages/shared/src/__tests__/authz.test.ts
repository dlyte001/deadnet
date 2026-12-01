/** Authorization tests (Property 15; Requirements 5.1, 5.2, 8.3, 8.12). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { deviceIdArb } from "./generators.js";
import { dmStreamId } from "../streams.js";
import {
  canAccessStream,
  filterAuthorizedStreams,
  isDmParticipant,
  type AuthorizationContext,
} from "../logic/authz.js";

function ctxFor(
  deviceId: string,
  memberships: string[] = ["general"],
  partners: string[] = [],
): AuthorizationContext {
  return {
    deviceId,
    channelMemberships: new Set(memberships),
    dmPartners: new Set(partners),
  };
}

describe("isDmParticipant", () => {
  it("accepts both participants regardless of identifier ordering", () => {
    expect(isDmParticipant("aaa", "dm:aaa:bbb")).toBe(true);
    expect(isDmParticipant("bbb", "dm:aaa:bbb")).toBe(true);
    expect(isDmParticipant("ccc", "dm:aaa:bbb")).toBe(false);
  });

  it("generated pairs: exactly the two sorted participants pass", () => {
    fc.assert(
      fc.property(deviceIdArb, deviceIdArb, deviceIdArb, (a, b, other) => {
        fc.pre(a !== b && other !== a && other !== b);
        const stream = dmStreamId(a, b);
        expect(isDmParticipant(a, stream)).toBe(true);
        expect(isDmParticipant(b, stream)).toBe(true);
        expect(isDmParticipant(other, stream)).toBe(false);
      }),
      { numRuns: 150 },
    );
  });

  it("rejects malformed stream identifiers", () => {
    expect(isDmParticipant("aaa", "garbage")).toBe(false);
    expect(isDmParticipant("aaa", "channel:general")).toBe(false);
  });
});

describe("canAccessStream", () => {
  it("channel access requires membership", () => {
    const member = ctxFor("dev1", ["general"]);
    const outsider = ctxFor("dev2", ["other"]);
    expect(canAccessStream(member, "channel:general")).toBe(true);
    expect(canAccessStream(outsider, "channel:general")).toBe(false);
  });

  it("DM access requires participation", () => {
    expect(canAccessStream(ctxFor("aaa"), "dm:aaa:bbb")).toBe(true);
    expect(canAccessStream(ctxFor("ccc"), "dm:aaa:bbb")).toBe(false);
  });

  it("sos:global is readable by every authenticated device", () => {
    expect(canAccessStream(ctxFor("anyone", []), "sos:global")).toBe(true);
  });

  it("malformed identifiers always deny", () => {
    const ctx = ctxFor("dev1", ["general"]);
    expect(canAccessStream(ctx, "")).toBe(false);
    expect(canAccessStream(ctx, "nonsense")).toBe(false);
    expect(canAccessStream(ctx, "channel:")).toBe(false);
  });
});

describe("filterAuthorizedStreams", () => {
  it("filters unauthorized streams from gap recovery", () => {
    const ctx = ctxFor("dev1", ["general"], []);
    const filtered = filterAuthorizedStreams(ctx, [
      "channel:general",
      "channel:secret",
      "dm:dev1:dev2",
      "dm:dev3:dev4",
      "sos:global",
      "garbage",
    ]);
    expect(filtered).toEqual(["channel:general", "dm:dev1:dev2", "sos:global"]);
  });

  it("authorized DM partners keep their stream", () => {
    const ctx = ctxFor("dev1", ["general"], []);
    const filtered = filterAuthorizedStreams(ctx, ["dm:dev1:dev2"]);
    expect(filtered).toEqual(["dm:dev1:dev2"]);
  });

  it("never returns more streams than requested", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("channel:general", "channel:other", "sos:global", "dm:a:b"), {
          maxLength: 20,
        }),
        (streamIds) => {
          const filtered = filterAuthorizedStreams(ctxFor("dev1", ["general"]), streamIds);
          expect(filtered.length).toBeLessThanOrEqual(streamIds.length);
        },
      ),
      { numRuns: 150 },
    );
  });
});
