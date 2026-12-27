import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { check, digest, uid, valid } from "./db.mjs";

// Like rate limits, pending ceremonies live only on this app instance.
const pending = (globalThis.brickChallenges ??= new Map());
export async function passkey({ d, me, token, jar, origin, login }, b) {
  const configured = process.env.APP_URL || "";
  const url = new URL(configured || "http://localhost:3000");
  check(
    origin === url.origin &&
      (url.protocol === "https:" || url.hostname === "localhost"),
    "Passkeys require the site’s HTTPS address in APP_URL or localhost:3000.",
  );
  const rpID = url.hostname;
  const adding = b.action === "addPasskey";
  if (adding || b.action === "removePasskey") check(me);
  if (b.action === "removePasskey") {
    check(
      typeof b.id === "string" &&
        (await d("passkeys").where({ member: me.id, id: b.id }).del()),
    );
    return {};
  }
  const now = Date.now();
  for (const [key, item] of pending)
    if (item.expires <= now) pending.delete(key);
  const cookie = "brickChallenge";
  if (!b.response) {
    if (adding)
      check(
        typeof b.password === "string" &&
          b.password.length <= 150 &&
          (await valid(b.password, me.password)),
        "Incorrect password",
      );
    const options = adding
      ? await generateRegistrationOptions({
          rpID,
          rpName: "BrickShare",
          userID: Buffer.from(me.id),
          userName: me.email,
          userDisplayName: me.name,
          authenticatorSelection: {
            residentKey: "required",
            userVerification: "required",
          },
          excludeCredentials: (
            await d("passkeys").where({ member: me.id })
          ).map((k) => ({ id: k.credential })),
        })
      : await generateAuthenticationOptions({
          rpID,
          userVerification: "required",
        });
    const key = uid();
    pending.set(key, {
      token,
      adding,
      member: me?.id,
      challenge: options.challenge,
      expires: now + 300000,
    });
    jar.set(cookie, key, {
      httpOnly: true,
      sameSite: "strict",
      secure: url.protocol === "https:",
      path: "/api",
      maxAge: 300,
    });
    return { options };
  }
  const key = jar.get(cookie)?.value;
  const item = pending.get(key);
  pending.delete(key);
  check(
    item &&
      item.token === token &&
      item.member === me?.id &&
      item.adding === adding,
    "Passkey request expired. Please try again.",
  );
  const args = {
    response: b.response,
    expectedChallenge: item.challenge,
    expectedOrigin: url.origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  };
  const failed =
    "Could not verify this passkey. Try again or use your password.";
  if (adding) {
    const result = await verifyRegistrationResponse(args).catch(() => null);
    check(result?.verified, failed);
    const { credential } = result.registrationInfo;
    await d("passkeys").insert({
      id: digest(credential.id),
      member: me.id,
      credential: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      created: now,
    });
    return {};
  }
  check(typeof b.response.id === "string", failed);
  const row = await d("passkeys")
    .where({ id: digest(b.response.id) })
    .first();
  check(
    row &&
      row.credential === b.response.id &&
      b.response.response?.userHandle ===
        Buffer.from(row.member).toString("base64url"),
    failed,
  );
  const result = await verifyAuthenticationResponse({
    ...args,
    credential: {
      id: row.credential,
      publicKey: Buffer.from(row.publicKey, "base64url"),
      counter: Number(row.counter),
    },
  }).catch(() => null);
  check(result?.verified, failed);
  check(
    await d("members").where({ id: row.member, disabled: 0 }).first(),
    failed,
  );
  check(
    await d("passkeys")
      .where({ id: row.id, counter: row.counter })
      .update({ counter: result.authenticationInfo.newCounter }),
    failed,
  );
  await login(row.member);
  return {};
}
