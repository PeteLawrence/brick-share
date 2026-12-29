import { Boxes, Users, Eye, ArrowLeftRight, Repeat2, Bell } from "lucide-react";

export const metadata = { title: "How BrickShare works · BrickShare" };

const features = [
  [
    Boxes,
    "Catalogue your sets",
    "Search by name, theme or set number in My Collection. Record missing pieces and build progress of each copy, even if you own the same set twice.",
  ],
  [
    Users,
    "Find friends",
    "Exchange friend codes with people in your group. Once a friend accepts your request, open Explore to browse the sets they’ve chosen to show you.",
  ],
  [
    Eye,
    "Choose what friends can see",
    "Choose For sharing to let friends request a set, or Not for sharing to show it without taking requests. Hidden sets and private notes are visible only to you.",
  ],
  [
    ArrowLeftRight,
    "Borrow and lend",
    "Request an available set in Explore. Once the owner accepts, the set is reserved. Record the handover when you meet, then use Loans to track who has it and confirm its return.",
  ],
  [
    Repeat2,
    "Swap sets for keeps",
    "Offer one of your sets in exchange for a friend’s set. A swap changes ownership permanently, so neither of you needs to return the set.",
  ],
  [
    Bell,
    "Keep up with requests",
    "Open the bell to see replies, reminders and returns. Follow a notification to the relevant request or loan, or send a reminder from Loans when you need a set back.",
  ],
];

export default function HowItWorks() {
  return (
    <main className="auth guide">
      <section>
        <div className="between">
          <span className="logo">
            <img src="/icon.svg" alt="" />
            BrickShare
          </span>
          <a href="/">Sign in</a>
        </div>
        <h1>How BrickShare works</h1>
        <p>
          BrickShare helps a private group of friends and family share LEGO
          sets. You arrange the handovers in person and keep track of each set
          here.
        </p>
        {features.map(([Icon, title, description]) => (
          <div className="guide-feature" key={title}>
            <h2 className="flex">
              <Icon aria-hidden="true" />
              {title}
            </h2>
            <p>{description}</p>
          </div>
        ))}
        <a href="/">Back to sign in</a>
      </section>
    </main>
  );
}
