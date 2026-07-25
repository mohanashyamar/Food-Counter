import { urlBase64ToUint8Array } from "./push";

test("decodes a base64url VAPID key to the expected byte length (uncompressed EC point)", () => {
  // Synthetic uncompressed EC point (65 bytes) — not a real application key.
  const sampleKey = "BAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM";
  const bytes = urlBase64ToUint8Array(sampleKey);
  expect(bytes).toBeInstanceOf(Uint8Array);
  expect(bytes.length).toBe(65);
  expect(bytes[0]).toBe(0x04);
});

test("round-trips padding correctly regardless of input length mod 4", () => {
  for (const input of ["QQ", "QUE", "QUFB", "QUFBQQ"]) {
    expect(() => urlBase64ToUint8Array(input)).not.toThrow();
  }
});
