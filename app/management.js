import { Hero } from "./hero";
import { useState } from "react";
import {
  Search,
  UserPlus,
  Mail,
  ShieldCheck,
  Clipboard,
  Link as LinkIcon,
  CheckCircle2,
  Users,
  Shield,
  KeyRound,
} from "lucide-react";

export function Management({ data, M, act, Avatar }) {
  const [pending, P] = useState(false),
    [q, Q] = useState("");
  const { users, invitations } = data.management;
  const matches = (s) => s.toLowerCase().includes(q.trim().toLowerCase());
  const rows = pending
    ? invitations.filter((x) => matches(x.email || "Open invitation"))
    : users.filter((x) => matches(x.name + " " + x.email));
  return (
    <div className="management">
      <Hero
        title="User Management"
        stats={[
          [Users, users.length, "accounts"],
          [
            ShieldCheck,
            users.filter((u) => u.isAdmin && !u.disabled).length,
            "active admins",
          ],
          [KeyRound, users.filter((u) => u.disabled).length, "disabled"],
          [Mail, invitations.length, "invites"],
        ]}
      />
      <div className="adminIntro between">
        <div>
          <p>
            {data.demo
              ? "Demo accounts are read-only. Account changes are available on private installations."
              : data.mailReady
                ? "Email delivery is configured. You can also share a link privately."
                : "Email delivery is off. Use a private link or configure SMTP on the server."}
          </p>
        </div>
        <div className="flex wrap">
          <button
            className="outline"
            disabled={data.demo}
            onClick={() => M("Create user")}
          >
            <UserPlus />
            Create user
          </button>
          <button
            className="primary"
            disabled={data.demo}
            onClick={() => M("Invite member")}
          >
            <Mail />
            Invite member
          </button>
        </div>
      </div>
      <div className="adminTools between">
        <div className="tabs">
          {["Users", "Invitations"].map((v, i) => (
            <button
              key={v}
              className={pending === !!i ? "chosen" : ""}
              onClick={() => {
                P(!!i);
                Q("");
              }}
            >
              {v} ({i ? invitations.length : users.length})
            </button>
          ))}
        </div>
        <div className="search">
          <Search />
          <input
            aria-label="Search accounts or invitations"
            type="search"
            placeholder={
              pending ? "Search invitations…" : "Search by name or email…"
            }
            value={q}
            onChange={(e) => Q(e.target.value)}
          />
        </div>
      </div>
      <div className="adminList">
        {!rows.length && (
          <div className="quiet">
            {pending ? <Mail /> : <Users />}
            <h3>{q ? "No matches" : "No invitations"}</h3>
            <p>
              {q
                ? "Try another search."
                : "Unused invitations appear here until used or revoked."}
            </p>
          </div>
        )}
        {rows.map((x) => {
          if (pending) {
            const expired = Number(x.expires) <= Date.now();
            return (
              <div key={x.ref} className="userRow">
                <span className="avatar">
                  {x.email ? <Mail /> : <LinkIcon />}
                </span>
                <div className="identity">
                  <strong>{x.email || "Open invitation"}</strong>
                  <small>
                    {expired ? "Expired" : "Expires"}{" "}
                    {new Date(+x.expires).toLocaleString()}
                  </small>
                </div>
                <span className={"badge " + (expired ? "b1" : "b3")}>
                  {expired ? "Expired" : "Pending"}
                </span>
                <div className="ops">
                  <button
                    className="outline"
                    onClick={() => {
                      if (
                        confirm(
                          "Replace this invitation? The previous link will stop working.",
                        )
                      )
                        act(
                          "renew",
                          { id: x.ref, send: !!(x.email && data.mailReady) },
                          "Invitation sent",
                        );
                    }}
                  >
                    {x.email && data.mailReady ? "Resend" : "New link"}
                  </button>
                  <button
                    className="danger"
                    onClick={() => {
                      if (confirm("Revoke this invitation?"))
                        act("revoke", { id: x.ref }, "Invitation revoked");
                    }}
                  >
                    Revoke
                  </button>
                </div>
              </div>
            );
          }
          const self = x.id === data.me,
            waiting = x.pending && !data.demo;
          return (
            <div className="userRow" key={x.id}>
              <Avatar person={x} />
              <div className="identity">
                <strong>
                  {x.name}
                  {self ? " (you)" : ""}
                </strong>
                <small>{x.email}</small>
              </div>
              <span className="flex role">
                {x.isAdmin ? (
                  <>
                    <ShieldCheck />
                    Administrator
                  </>
                ) : (
                  <>
                    <Users />
                    Member
                  </>
                )}
              </span>
              <span
                className={
                  "badge " + (x.disabled ? "b1" : waiting ? "b3" : "b0")
                }
              >
                {x.disabled ? "Disabled" : waiting ? "Setup pending" : "Active"}
              </span>
              <div className="ops">
                {!self && !data.demo && (
                  <>
                    {!x.disabled && (
                      <>
                        {(data.mailReady || !x.isAdmin) && (
                          <button
                            onClick={() => {
                              if (
                                confirm(
                                  (data.mailReady ? "Email a" : "Generate a") +
                                    " new " +
                                    (waiting ? "setup" : "password reset") +
                                    " link for " +
                                    x.email +
                                    "? Previous links will stop working.",
                                )
                              )
                                act("resetUser", { id: x.id }, "Link sent");
                            }}
                          >
                            <KeyRound />
                            {waiting
                              ? data.mailReady
                                ? "Send setup link"
                                : "Setup link"
                              : "Reset password"}
                          </button>
                        )}
                        {!waiting && (
                          <button
                            onClick={() => {
                              if (
                                confirm(
                                  (x.isAdmin
                                    ? "Remove administrator access from "
                                    : "Give full administrator access to ") +
                                    x.email +
                                    "? This will sign them out.",
                                )
                              )
                                act(
                                  "role",
                                  { id: x.id, admin: !x.isAdmin },
                                  "Permissions updated",
                                );
                            }}
                          >
                            <Shield />
                            {x.isAdmin ? "Make member" : "Make admin"}
                          </button>
                        )}
                      </>
                    )}
                    <button
                      className={x.disabled ? "outline" : "danger"}
                      onClick={() => {
                        if (
                          confirm(
                            (x.disabled
                              ? "Enable access for "
                              : "Disable access and sign out ") +
                              x.email +
                              "?",
                          )
                        )
                          act(
                            "disable",
                            { id: x.id, disabled: !x.disabled },
                            x.disabled ? "Access enabled" : "Access disabled",
                          );
                      }}
                    >
                      {x.disabled ? "Enable access" : "Disable access"}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AddAccount({ create, act, ready }) {
  const [email, E] = useState(""),
    [saving, S] = useState(false);
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault();
        const send = e.nativeEvent.submitter?.value === "send";
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        S(true);
        try {
          await act(
            create ? "createUser" : "invite",
            { ...fields, send },
            create ? "Account created. Setup email sent." : "Invitation sent",
          );
        } finally {
          S(false);
        }
      }}
    >
      <p>
        {create
          ? "Create a member account now. They’ll choose their own password through a one-time setup link."
          : "Invite someone to register. Enter their email to restrict the invitation to that address, or leave it blank for an open link."}{" "}
        Links expire after seven days.
        {!ready &&
          " After generating the link, you can email it from your email app."}
      </p>
      {create && (
        <label>
          Display name
          <input name="name" required maxLength="50" />
        </label>
      )}
      <label>
        Email address
        <input
          name="email"
          type="email"
          value={email}
          onChange={(e) => E(e.target.value)}
          maxLength="200"
          required={create}
          placeholder="name@example.com"
        />
      </label>
      {ready && (
        <button className="primary" value="send" disabled={saving || !email}>
          <Mail />
          {create ? "Create and email setup link" : "Send invitation"}
        </button>
      )}
      <button
        value="link"
        className={ready ? "outline" : "primary"}
        disabled={saving}
      >
        <LinkIcon />
        {create ? "Create and get setup link" : "Generate invitation"}
      </button>
      {saving && <small role="status">Processing…</small>}
    </form>
  );
}

function emailDraft({ email = "", kind, value }) {
  const setup = kind === "setup";
  const subject = setup ? "Set up your BrickShare account" : "Join BrickShare";
  const instruction = setup
    ? "Choose a password to finish setting up your BrickShare account."
    : email
      ? "Register for BrickShare using this email address."
      : "You’re invited to join BrickShare.";
  const body = [
    instruction,
    value,
    "This private link works once and expires in seven days.",
  ].join("\r\n\r\n");
  const to = encodeURIComponent(email).replace("%40", "@");
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function PrivateLink({ url, say }) {
  return (
    <>
      <div className="flex">
        <CheckCircle2 />
        Single-use link ready
      </div>
      <p>
        Share this link privately with the intended member. It expires in{" "}
        {url.kind === "reset" ? "one hour" : "seven days"}. You won’t be able to
        view it again after closing this window.
      </p>
      <input
        readOnly
        aria-label="Private link"
        value={url.value}
        onFocus={(e) => e.target.select()}
      />
      <button
        className="primary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url.value);
            say("Link copied");
          } catch {
            say("Select the link and copy manually");
          }
        }}
      >
        <Clipboard />
        Copy link
      </button>
      {url.kind !== "reset" && (
        <a className="outline flex" href={emailDraft(url)}>
          <Mail />
          Email link in my email app
        </a>
      )}
    </>
  );
}

export function Recovery({ secret, api, ready, Logo }) {
  const [step, S] = useState(secret ? "reset" : "request"),
    [error, E] = useState(""),
    [busy, B] = useState(false);
  return (
    <div className="auth">
      <section>
        <Logo />
        <h2>
          {
            {
              reset: "Choose your password",
              request: "Forgot your password?",
              sent: "Check your email",
              done: "Password saved",
            }[step]
          }
        </h2>
        {step === "sent" ? (
          <p>
            If the address matches an active account, a reset link will be sent.
            It expires in one hour.
          </p>
        ) : step === "done" ? (
          <p>Sign in with your new password.</p>
        ) : !secret && !ready ? (
          <p>
            Email delivery isn’t set up. Contact a group administrator to
            request a reset link.
          </p>
        ) : (
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault();
              const fields = Object.fromEntries(new FormData(e.currentTarget));
              B(true);
              E("");
              try {
                if (secret) {
                  if (fields.password !== fields.confirm)
                    throw Error("The passwords don’t match.");
                  await api("reset", { secret, password: fields.password });
                  history.replaceState(null, "", "/");
                  S("done");
                } else {
                  await api("forgot", fields);
                  S("sent");
                }
              } catch (e) {
                E(e.message);
              } finally {
                B(false);
              }
            }}
          >
            {secret ? (
              <>
                <label>
                  New password
                  <input
                    type="password"
                    autoComplete="new-password"
                    name="password"
                    required
                    minLength="10"
                    maxLength="150"
                    placeholder="At least 10 characters"
                  />
                </label>
                <label>
                  Confirm password
                  <input
                    type="password"
                    autoComplete="new-password"
                    name="confirm"
                    required
                    minLength="10"
                    maxLength="150"
                  />
                </label>
              </>
            ) : (
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                />
              </label>
            )}
            {error && (
              <p className="danger" role="alert">
                {error}
              </p>
            )}
            <button disabled={busy} className="primary">
              {secret ? "Save password" : "Send reset link"}
            </button>
          </form>
        )}
        <button onClick={() => location.replace("/")}>Back to sign in</button>
      </section>
    </div>
  );
}
