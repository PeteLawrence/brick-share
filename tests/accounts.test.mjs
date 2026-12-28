import { test } from "node:test";
import assert from "node:assert/strict";
import { connect, init, valid, hash } from "../db.mjs";
import { adminView, manage, consumeInvite, reset } from "../accounts.mjs";
test("invite restrictions, account setup, roles, reset invalidation and session revocation", async () => {
  const d = await init(connect("sqlite", ":memory:"));
  try {
    const owner = {
      id: "founder",
      isAdmin: 1,
      name: "Owner",
      email: "admin@example.org",
      password: await hash("founder-pass"),
      role: "admin",
    };
    await d("members").insert(owner);
    const run = (action, b) => manage(d, owner, action, b);
    const email = "test@example.org";
    const invitation = await run("invite", { email });
    const first = invitation.fragment.split("=")[1];
    await assert.rejects(consumeInvite(d, first, "wrong@example.org"));
    const view = await adminView(d);
    assert.equal(view.users[0].password, undefined);
    assert.equal(view.invitations[0].token, undefined);
    const next = await run("renew", { id: view.invitations[0].ref });
    await assert.rejects(consumeInvite(d, first, email));
    const second = next.fragment.split("=")[1];
    await d.transaction((t) => consumeInvite(t, second, email, "new-member"));
    assert.deepEqual(await d("friendships").first(), {
      first: owner.id,
      second: "new-member",
      sender: owner.id,
      accepted: 1,
    });
    await assert.rejects(consumeInvite(d, second, email));
    const setup = await run("createUser", { name: "Test", email });
    const member = await d("members").where({ email }).first();
    const { id } = member;
    await assert.rejects(manage(d, member, "invite", {}));
    await assert.rejects(run("role", { id, admin: true }));
    await assert.rejects(run("role", { id: owner.id, admin: false }));
    await assert.rejects(run("disable", { id: owner.id, disabled: true }));
    await reset(d, setup.fragment.split("=")[1], "test-password-a");
    await assert.rejects(
      reset(d, setup.fragment.split("=")[1], "test-password-b"),
    );
    await d("sessions").insert({ token: "session-1", member: id });
    await d("passkeys").insert({
      id: "test-key",
      member: id,
      credential: "credential",
      publicKey: "key",
      counter: 0,
      created: Date.now(),
    });
    const recovery = await run("resetUser", { id });
    await reset(d, recovery.fragment.split("=")[1], "test-password-b");
    assert.equal(await d("sessions").first(), undefined);
    assert.equal(await d("passkeys").first(), undefined);
    assert.ok(
      await valid(
        "test-password-b",
        (await d("members").where({ id }).first()).password,
      ),
    );
    const stale = await run("resetUser", { id });
    await run("role", { id, admin: true });
    await assert.rejects(
      reset(d, stale.fragment.split("=")[1], "test-password-c"),
    );
    assert.equal((await d("members").where({ isAdmin: 1 })).length, 2);
    await run("role", { id, admin: false });
    const expiring = await run("resetUser", { id });
    await d("passwordLinks").update({ expires: 0 });
    await assert.rejects(
      reset(d, expiring.fragment.split("=")[1], "test-password-c"),
    );
    await run("disable", { id, disabled: true });
    await assert.rejects(run("resetUser", { id }));
  } finally {
    await d.destroy();
  }
});
