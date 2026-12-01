/**
 * Device authentication (Requirements 2.5-2.10).
 * 32-byte cryptographically secure tokens; only SHA-256 hashes are stored.
 */
import { createHash, randomBytes } from "node:crypto";
import { DeviceRegistrationSchema } from "@deadnet/shared";
import type { DeadnetDatabase, DeviceRow } from "./db/database.js";

export function generateToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export class Authenticator {
  constructor(private readonly db: DeadnetDatabase) {}

  /**
   * Initial registration. The raw token is returned exactly once; the server
   * stores only its hash. Device IDs are generated server-side to guarantee
   * uniqueness and validity.
   */
  register(input: { username: string }): { device: DeviceRow; token: string } {
    const parsed = DeviceRegistrationSchema.safeParse({
      deviceId: "x".repeat(16),
      username: input.username,
    });
    if (!parsed.success) {
      throw Object.assign(new Error(parsed.error.issues[0]?.message ?? "invalid"), {
        code: "VALIDATION_ERROR",
      });
    }
    const deviceId = `dev${randomBytes(8).toString("hex")}`;
    const token = generateToken();
    const device = this.db.createDevice(deviceId, input.username, hashToken(token));
    return { device, token };
  }

  /** Authenticated reconnection: token hash resolves exactly one device. */
  verify(token: string): DeviceRow | null {
    if (!/^[0-9a-f]{64}$/.test(token)) return null;
    const device = this.db.getDeviceByTokenHash(hashToken(token));
    return device ?? null;
  }
}
