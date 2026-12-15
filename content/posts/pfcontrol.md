---
title: PFControl: ATC strip management for Project Flight
date: 2025-06-01
---

![PFControl](https://api.cephie.app/img/oMG0DKOR)

> PFControl is no longer active. pfcontrol.com is offline, but the code is still [on GitHub](https://github.com/cephie-studios/pfcontrol-2).

I started building PFControl when I was 15. The goal was simple: give air traffic controllers on Project Flight a strip system that feels like the real thing: fast to use, reliable under load, and built for people who actually control traffic every day.

## What it did

PFControl was a web-based ATC strip management platform. Controllers got a digital strip board for tracking aircraft through clearance, ground, tower, and handoff phases. Instead of juggling spreadsheets or improvised tools, everything lived in one interface tuned for VATSIM-style operations.

The platform grew into one of the most-used tools in the Project Flight ecosystem, with over 12,000 registered users and around 500 daily active users.

## Why strips matter

Electronic flight strips are how controllers maintain situational awareness. A good strip system needs to show aircraft state at a glance, let you move strips between bays as aircraft progress, stay responsive when dozens of aircraft are active, and sync state so multiple controllers are never working from stale data.

## Where it ended up

PFControl ran in production for years, and a lot of how I think about uptime, migrations and not breaking things for real users comes from it.

It's offline now, but the source is still available [on GitHub](https://github.com/cephie-studios/pfcontrol-2) if you want to see how it worked.
