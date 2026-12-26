import { useState, useEffect, useRef } from "react";
import {
  Bell,
  BellRing,
  Mail,
  MailOpen,
  CheckCheck,
  ArrowLeftRight,
  Inbox as Tray,
  Settings,
  ChevronLeft,
  Clock3,
} from "lucide-react";
const setting = (me) => "brick-notify-" + me;
function supported() {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    window.isSecureContext
  );
}
function allowed(me) {
  try {
    return (
      supported() &&
      Notification.permission === "granted" &&
      localStorage.getItem(setting(me)) === "on"
    );
  } catch {
    return false;
  }
}

export function useAlerts(data, say, show) {
  const previous = useRef(null);
  useEffect(() => {
    if (!data?.me) {
      previous.current = null;
      return;
    }
    const before = previous.current;
    previous.current = {
      me: data.me,
      ids: new Set(data.notifications.map((n) => n.id)),
    };
    if (before?.me !== data.me) return;
    const fresh = data.notifications.filter(
      (n) => !n.seen && !before.ids.has(n.id),
    );
    if (!fresh.length) return;
    const title =
      fresh.length > 1 ? fresh.length + " new notifications" : fresh[0].heading;
    say(title);
    if (allowed(data.me)) {
      try {
        const notification = new Notification("BrickShare · " + title, {
          body: fresh[0].body,
          icon: "/icon.svg",
          tag: fresh[0].id,
        });
        notification.onclick = () => {
          window.focus();
          show();
          notification.close();
        };
      } catch {
        say("Browser alerts unavailable. Check the notification bell.");
      }
    }
  }, [data]);
}

export function Inbox({ data, mark, visit, act }) {
  const [saving, setSaving] = useState(null);
  const [filter, F] = useState("All"),
    [preferences, P] = useState(false),
    [enabled, E] = useState(allowed(data.me)),
    [problem, W] = useState("");
  const unread = data.notifications.filter((n) => !n.seen);
  async function toggle() {
    W("");
    try {
      if (!enabled) {
        if ((await Notification.requestPermission()) !== "granted") {
          W("Allow notifications in your browser’s site settings.");
          return;
        }
        const sample = new Notification("BrickShare alerts enabled", {
          icon: "/icon.svg",
        });
        setTimeout(() => sample.close(), 3000);
      }
      localStorage.setItem(setting(data.me), enabled ? "off" : "on");
      E(!enabled);
    } catch {
      W(
        "This browser cannot show desktop alerts. In-app notifications are still available.",
      );
    }
  }
  if (preferences)
    return (
      <>
        <button className="back" onClick={() => P(false)}>
          <ChevronLeft />
          Inbox
        </button>
        <h3>Preferences</h3>
        <div className="preference">
          <label>
            <Mail />
            Email alerts
            <input
              type="checkbox"
              checked={saving ?? (data.emailAlerts && data.mailReady)}
              disabled={!data.mailReady || saving !== null}
              onChange={async (e) => {
                const enabled = e.target.checked;
                setSaving(enabled);
                try {
                  await act("emailPreference", { enabled });
                } finally {
                  setSaving(null);
                }
              }}
            />
          </label>
          <p>
            {data.demo
              ? "Email is disabled in the demo."
              : data.mailReady
                ? "Send new activity and return reminders to your account email."
                : data.admin
                  ? "Configure SMTP and APP_URL on the server to enable email delivery."
                  : "The administrator hasn’t set up email delivery yet."}
          </p>
        </div>
        <div className="preference">
          <label>
            <BellRing />
            Browser alerts
            <input
              type="checkbox"
              checked={enabled}
              disabled={!supported()}
              onChange={toggle}
            />
          </label>
          <p>
            {supported()
              ? "Show alerts on this device while BrickShare is open."
              : "Browser alerts need HTTPS and a supported browser."}
          </p>
          {problem && <p role="alert">{problem}</p>}
        </div>
      </>
    );
  const list = filter === "All" ? data.notifications : unread;
  return (
    <>
      <div className="between">
        <div className="tabs inboxTabs">
          {["All", "Unread"].map((label) => (
            <button
              key={label}
              className={filter === label ? "chosen" : ""}
              onClick={() => F(label)}
            >
              {label}
              {label === "Unread" ? " (" + unread.length + ")" : ""}
            </button>
          ))}
        </div>
        <button
          onClick={() => P(true)}
          aria-label="Preferences"
          title="Preferences"
        >
          <Settings />
          Preferences
        </button>
      </div>
      {unread.length > 0 && (
        <button className="markall" onClick={() => mark(unread, true)}>
          <CheckCheck />
          Mark all as read
        </button>
      )}
      <div className="inbox">
        {!list.length && (
          <div className="quiet">
            <Bell />
            <h3>
              {filter === "Unread"
                ? "You’re all caught up"
                : "No notifications yet"}
            </h3>
            <p>Requests, loans, transfers and swaps appear here.</p>
          </div>
        )}
        {list.map((n) => {
          const Icon =
            n.event === "Reminder"
              ? Clock3
              : ["Lent", "Returned", "Completed"].includes(n.event)
                ? ArrowLeftRight
                : Tray;
          return (
            <div className={"event " + (n.seen ? "" : "fresh")} key={n.id}>
              <button className="eventBody" onClick={() => visit(n)}>
                <span className="eventIcon">
                  <Icon />
                </span>
                <span>
                  <strong>{n.heading}</strong>
                  <span className="summary">{n.body}</span>
                  <small>
                    {new Date(+n.created).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </small>
                </span>
              </button>
              <button
                className="mark"
                title={n.seen ? "Mark unread" : "Mark read"}
                aria-label={n.seen ? "Mark unread" : "Mark read"}
                onClick={() => mark([n], !n.seen)}
              >
                {n.seen ? <Mail size={16} /> : <MailOpen size={16} />}
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
