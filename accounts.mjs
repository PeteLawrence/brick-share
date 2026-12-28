import { friendInviter } from "./friendships.mjs";
import { z } from "zod";
import { uid, hash, digest, check, demo } from "./db.mjs";
import { mailEnabled, sendAccountLink } from "./mail.mjs";

const week = 7 * 86400000;
const id = z.string().min(1).max(64);
export const address = z.string().trim().toLowerCase().pipe(z.email().max(200));
const label = z.string().trim().min(1).max(50);
const secret = () => uid() + uid();
const expired = "This link is invalid, expired or already used.";

export async function adminView(d) {
  const users = await d("members")
    .select(
      "id",
      "name",
      "email",
      "isAdmin",
      "disabled",
      d.raw("case when password is null then 1 else 0 end as pending"),
    )
    .orderBy("name");
  const invitations = await d("invites")
    .select("ref", "email", "expires")
    .orderBy("expires", "desc");
  return { users, invitations };
}
export async function consumeInvite(t, invite, email, member) {
  const query = t("invites")
    .where({ token: digest(z.string().trim().max(128).parse(invite)) })
    .where("expires", ">", Date.now())
    .where((q) => q.whereNull("email").orWhere({ email }));
  const row = await query.clone().forUpdate().first("inviter");
  check(
    row && (await query.del()),
    "Invitation invalid, expired or issued to another email address",
  );
  if (row.inviter) await friendInviter(t, row.inviter, member);
}

async function issue(d, member, send) {
  const key = secret(),
    token = digest(key);
  const kind = member.password ? "reset" : "setup";
  const expires = Date.now() + (kind === "reset" ? 3600000 : week);
  await d.transaction(async (t) => {
    const current = await t("members")
      .where({ id: member.id, disabled: 0 })
      .forUpdate()
      .first();
    check(
      current &&
        current.password === member.password &&
        (!current.isAdmin || send),
      "Administrator resets require email delivery",
    );
    await t("passwordLinks").where({ member: member.id }).del();
    await t("passwordLinks").insert({ token, member: member.id, expires });
  });
  if (!send) return { fragment: "#reset=" + key, kind };
  try {
    await sendAccountLink(d, member.email, kind, key);
  } catch (e) {
    await d("passwordLinks").where({ token }).del();
    throw e;
  }
  return { sent: true, kind };
}
export async function forgot(d, email) {
  const member = await d("members").where({ email, disabled: 0 }).first();
  if (member && mailEnabled()) await issue(d, member, true);
}
export async function reset(d, value, password) {
  const token = digest(z.string().max(128).parse(value));
  const link = await d("passwordLinks")
    .where({ token })
    .where("expires", ">", Date.now())
    .first();
  check(link, expired);
  const encoded = await hash(password);
  await d.transaction(async (t) => {
    const member = await t("members")
      .where({ id: link.member, disabled: 0 })
      .forUpdate()
      .first();
    check(
      member &&
        (await t("passwordLinks")
          .where({ token, member: link.member })
          .where("expires", ">", Date.now())
          .del()),
      expired,
    );
    await t("members").where({ id: member.id }).update({ password: encoded });
    await t("passkeys").where({ member: member.id }).del();
    await t("sessions").where({ member: member.id }).del();
  });
}
export const adminActions = [
  "invite",
  "renew",
  "revoke",
  "createUser",
  "resetUser",
  "role",
  "disable",
];
export async function manage(d, me, a, b) {
  check(me?.isAdmin && !demo, "Administrator access required");
  if (a === "invite" || a === "renew" || a === "revoke") {
    const old =
      a === "invite"
        ? null
        : await d("invites")
            .where({ ref: id.parse(b.id) })
            .first();
    if (a !== "invite") check(old, "Invitation no longer available");
    if (a === "revoke") {
      await d("invites").where({ token: old.token }).del();
      return {};
    }
    const email = old ? old.email : b.email ? address.parse(b.email) : null;
    const send = b.send === true;
    if (send) check(email && mailEnabled(), "Email delivery is not configured");
    const key = secret(),
      ref = uid(),
      token = digest(key);
    await d.transaction(async (t) => {
      if (old)
        check(
          await t("invites").where({ token: old.token }).del(),
          "Invitation no longer available",
        );
      if (email) {
        check(
          !(await t("members").where({ email }).first()),
          "This email already has an account",
        );
        await t("invites").where({ email }).del();
      }
      await t("invites").insert({
        token,
        ref,
        inviter: old?.inviter ?? me.id,
        email,
        expires: Date.now() + week,
      });
    });
    if (send) {
      await sendAccountLink(d, email, "invite", key);
      return { sent: true };
    }
    return { fragment: "?invite=" + key };
  }
  if (a === "createUser") {
    const email = address.parse(b.email),
      name = label.parse(b.name);
    const send = b.send === true;
    if (send) check(mailEnabled(), "Email delivery is not configured");
    const member = { id: uid(), email, name, password: null };
    await d.transaction(async (t) => {
      check(
        !(await t("members").where({ email }).first()),
        "This email already has an account",
      );
      await t("invites").where({ email }).del();
      await t("members").insert(member);
    });
    try {
      return await issue(d, member, send);
    } catch {
      return {
        warning: "Account created. Use Send setup link to try delivery again.",
      };
    }
  }
  const target = id.parse(b.id);
  check(target !== me.id, "You cannot change your own access");
  if (a === "resetUser") {
    const member = await d("members")
      .where({ id: target, disabled: 0 })
      .first();
    check(member);
    return issue(d, member, mailEnabled());
  }
  return d.transaction(async (t) => {
    // Serialize role changes and recheck the acting admin before updating access.
    const users = await t("members")
      .whereIn("id", [me.id, target])
      .orderBy("id")
      .forUpdate();
    check(
      users.some((u) => u.id === me.id && u.isAdmin && !u.disabled),
      "Administrator access required",
    );
    const user = users.find((u) => u.id === target);
    check(user);
    if (a === "role") {
      check(!user.disabled && user.password, "Activate the account first");
      await t("members")
        .where({ id: target })
        .update({ isAdmin: +z.boolean().parse(b.admin) });
    } else {
      await t("members")
        .where({ id: target })
        .update({ disabled: +z.boolean().parse(b.disabled) });
    }
    await t("sessions").where({ member: target }).del();
    await t("passwordLinks").where({ member: target }).del();
    return {};
  });
}
