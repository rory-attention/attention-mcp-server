# Brief: The AE-Following Desktop App

> Scratch brief to kick off a focused desktop-only exploration session.
> This is product/strategy thinking — unrelated to the MCP server code that happens
> to live in this repo. The branch is just a carrier so the doc travels between sessions.

## The thesis

Attention should follow an AE everywhere they work and become their daily driver —
not a tool management deploys *at* them. A persistent desktop presence (we already
have a desktop app to build on) that:

- Lives in the menu bar / behind a global hotkey, always one keystroke away
- Initiates recordings from anywhere — Zoom, Meet, Teams, **and in-person** (mic)
- Puts super agent at the AE's fingertips *mid-workflow*, not as a separate destination
- Surfaces pre-call briefs automatically before a meeting starts
- Pushes post-call notes + CRM updates with zero clicks
- Holds persistent, AE-owned context across calls + email + CRM + Slack

## Why now

- AEs love Granola, Scratchpad, etc. — tools built *for the IC*, that quietly produce
  the artifacts management wants downstream.
- We're losing deals to **Glyphic** on **AE experience**, not on analytics depth.
- Attention's current shape reads as "management measures ICs" (scorecards, coaching),
  so the AE never falls in love — and at deal time champions whoever they actually like.

## The strategic bet (and the honest tradeoff)

Flip the surface: **AE gets value first**, and the manager value (scorecards, coaching,
forecasting) becomes a *consequence* of an app the AE already loves, not the headline.

The wedge is **not** "record from anywhere." It's **persistent context the AE owns** —
their whole history one Cmd+K away, feeling personal. That competes on "AE's daily
driver," a category Glyphic isn't really in yet either.

Tradeoff to commit to up front — this is a positioning shift, not a feature add:

- Sales motion changes: bottom-up AE adoption *alongside* top-down manager sale
- Pricing likely changes: per-seat AE love vs. team scorecard package
- The coaching/scorecard narrative has to become the downstream payoff, not the pitch
- **Risk:** half-shipping an AE-loved app while still leading with manager dashboards
  gets neither audience. The org has to actually commit.

## Field signal — Clay call (2026-05-22)

10-min research call with Zoe Bhargava (Clay). Directly relevant data point:
- Probed **why Clay runs both Gong AND Granola** — the redundancy is itself the signal
  that the AE-experience layer is unmet by the incumbent recorder.
- Real adoption gatekeeper is Clay's **Go-to-Market Ops team**, not the individual.
- Call link: https://app.attention.tech/conversations/21e602fb-5c4e-491e-91fa-cbc59168b69b

Open follow-ups from that call: Slack Zoe with follow-up Qs + intro to GTM Ops; seed
free licenses to select Clay users.

## Questions to explore in the desktop session

1. What is the *single* first moment of AE delight we ship — the "Granola moment"?
2. Menu-bar/hotkey UX: what's always-on vs. summoned? What's the zero-click path?
3. In-person capture: how do we make customer-dinner / hallway notes effortless?
4. Pre-call brief: what's in it, where does the context come from, when does it appear?
5. Persistent memory model: what does the AE "own," and how does it span call/email/CRM/Slack?
6. How does manager value (scorecards/forecasting) fall out of AE usage *without* feeling like surveillance?
7. Pricing/packaging: what does AE-first per-seat look like next to the existing team motion?
8. What's the smallest shippable version that an AE would choose over Granola tomorrow?

## Suggested first steps for the desktop session

- Audit the current desktop app: what exists, what's the architecture, what can host this.
- Sketch the menu-bar + hotkey interaction model and the pre-call brief surface.
- Define the v0 "daily driver" scope and the one delight moment to nail first.
