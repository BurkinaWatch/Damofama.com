---
name: Replit package firewall updates
description: Safe dependency recovery when an imported app's lockfile is blocked by Replit's package security policy.
---

When an install is blocked by Replit's package security policy, do not bypass the firewall. Check the latest compatible release of the blocked package and update within the existing parent range. For a transitive dependency constrained by an upstream parent, use the smallest compatible npm override. Verify package metadata and integrity, then retry the lockfile install.

**Why:** Imported lockfiles can pin versions that Replit blocks, preventing the app from starting until a safe compatible release is selected.

**How to apply:** Use this only for packages named in a security-policy denial. Avoid unrelated upgrades and direct-download workarounds.
