# AGENTS.md — Sunbay Checkout iOS SDK

Development conventions for all AI agents and engineers working in this repository.
Part of the Checkout capability in the Sunbay workspace. Project map for navigation only: `meta/wiki/capabilities/checkout.md` (from the workspace root). This repo stays self-contained.
**Read this file and `docs/product-spec.md` in full before touching payment code.**

This repository is a **standalone git repo** (independent from the `checkout` web repo and the
`checkout-sdk-android` repo). It must be fully self-contained: all context needed to build
the SDK lives in `docs/`. Do not assume access to the `checkout` repo at runtime.

---

## 1. What this is

The **Sunbay Checkout iOS SDK** — a native payment SDK embedded by ISV apps (the customer's own
iPhone app). It renders native payment UI (card form, Apple Pay button, saved-card list) and
confirms payments against the Sunbay backend.

**Pure-native approach.** Card data is collected in native UIKit controls, RSA-encrypted locally,
and sent directly to the backend. There is **no embedded WebView for card collection** — the earlier
WebView-hosted-page experiment (`sunbay-pay-sdk`) is abandoned.

First release ships **L1 (PaymentSheet, black-box page)** and **L2 (Elements: `CheckoutElements` +
`ExpressCheckoutElement` + `CardElement`)**; the old L3 `ApplePayButton` was removed. COF (saved cards) is a **first-release** feature.

Full design: `docs/product-spec.md`. Security/PCI: `docs/security-and-pci.md`.

---

## 2. Hard rules (non-negotiable)

1. **Swift only.** Follow Apple's official APIs (PassKit, Swift Concurrency, URLSession) and payment
   brand guidelines. Minimum iOS target locked after real-device verification (prototype: iOS 15).
2. **English only in code and docs.** All source code — comments, doc comments, identifiers,
   string literals, test names, commit messages — and all repo docs (`README.md`, `AGENTS.md`,
   `docs/`) are written in **English**. Chinese is allowed only in external spec/brainstorming
   artifacts and in conversation, never inside this repository. (Technical terms stay in English.)
3. **Small, stable public API.** Internal types must not leak across the public boundary. Semantic
   versioning; breaking changes bump major.
3. **Card values, wallet tokens, COF secrets, and the RSA-encrypted payload must never** be written
   to logs, analytics, crash reports, or any public callback/return value.
4. **Sensitive data boundary is cohesive.** Only `CardEncryptor` touches plaintext card data; only
   `CredentialStore` holds secrets. Plaintext is held only in transient values and released right after encryption (not guaranteed erased from memory; never claim "erased"). Nothing
   sensitive is persisted (no UserDefaults / file / Keychain / UIPasteboard).
5. **Payment truth = server-confirmed terminal state; the SDK does not poll for it.** Wallet
   authorization success only means a token was obtained, not that the transaction succeeded. The
   submit lock covers only the in-flight submit request and is released the moment the request
   returns (success / failure / processing), never waiting on a poll or a backend terminal state.
   The SDK does not client-poll the backend for the result: an async-undetermined result is
   reported as `pending` / `unknown` (never `failed`), and the host reconciles via
   `retrievePayment` / webhook. On a lost response within one in-flight attempt the SDK may query
   once (not a loop) before concluding `unknown`; it never blindly resubmits. See
   `docs/superpowers/specs/2026-11-06-submit-lock-and-no-poll-realignment-design.md`.
6. **Core is UI-agnostic.** `CheckoutController` and the Core layer import no UIKit/PassKit UI types;
   they depend on protocols only. This is what makes L2 a zero-rework addition later.
7. **Backend contract is not final.** The SDK now ships real adapters (`SunbayAPIClient`,
   `HTTPPaymentService`; `SunbayCheckout(configuration:)` talks to the real backend), but they sit
   behind the `PaymentService`/`CofService` protocols so adapters can be swapped without touching
   Core/UI. The contract in `docs/product-spec.md` §7 is what was verified live against dev; the
   saved-card list and anything not yet verified remain a mock baseline. Features built ahead of their
   API, and open verification items, are tracked in `docs/real-api-integration-checklist.md`; read it
   before wiring any real endpoint and update it when you build something against a mock.

## 2a. API documentation contract (non-negotiable)

The public API is documented in `docs/api/api.md` (reference) and `docs/api/guide.md` (integration
guide). They are part of the product and must never drift from the code.

**Triggers.** Any change that affects what an integrator sees or calls:
- Adding, removing, renaming or re-typing a `public` symbol, parameter, property, enum case or protocol requirement.
- Changing a default value, an availability rule (for example when an element is `isAvailable`), a precedence rule, threading
  (`@MainActor`) or a documented behavior of a call.
- Adding, removing or renaming a `CheckoutError` code, a warning code or a `CheckoutOutcome` mapping.
- Changing `CheckoutConfiguration.Environment` hosts, supported locales, minimum iOS version or the Apple Pay setup requirements.

**Required in the same change (same branch, same PR):**
1. Update `docs/api/api.md` for every affected symbol, default and error code.
2. Update `docs/api/guide.md` where an example, a recommended flow or a "what to do" table is affected.
3. Update `README.md` if its Quick start, Theming or Distribution sections are affected.
4. Update the in-repo consumers of the changed API: `Example/SunbayCheckoutDemo` (and `Sources/SunbayCheckoutTestSupport` if it uses the symbol).
   The Example must still build against the new API.
5. Check the showcase app (`../../web/checkout/showcase/sdk-for-ios`, see section 4). If it uses the changed API, update it in its own repo on its own branch and
   commit, in the same working session, and say so in the report. If it is unaffected, say that explicitly.
6. A breaking change bumps MAJOR (section 2, rule 3; `docs/releasing.md`). Say so in the docs change.
7. Update the tests of the changed logic (section 4).

**Review gate.** Before reporting a task done, run a self-check: list every `public` symbol touched by the diff
(`git diff -U0 -- Sources | grep -E '^[+-].*\bpublic\b'`) and confirm each is reflected in `docs/api/api.md`. A change to the public
surface without a matching docs change is incomplete.
The grep only catches signature changes. Also check behavior changes that touch no `public` line: new or changed
error codes (`grep -rhoE '"[A-Z][A-Z0-9_]{5,}"' Sources` against `api.md`), outcome mapping, retry or duplicate-submit rules,
accepted inputs (for example the redirect URL scheme check) and security behavior. Document each in `api.md` or `guide.md`.

**Doc rules.** English only. Document behavior and defaults as the code has them, not as intended. Never put card values, secrets or real
credentials in examples. Keep `api.md` structured as: signature block, then a table or list of semantics.

## 3. Code organization

See `docs/product-spec.md` §6.2 for the full tree. In short:
`Sources/SunbayCheckout/{Public, UI, Core}` + `Tests` + `Example/{SunbayCheckoutDemo, ApplePayProbe}`.
Distribution: **Swift Package Manager** primary; XCFramework reserved/on-demand; CocoaPods not planned.

The tree also now includes:
- `Sources/SunbayCheckout/UI/{Theme, Content, Content/Components, Container}/` — the redesigned UI layer:
  `Theme/` (ResolvedAppearance / ColorHex / AppearanceDefaults), the host-agnostic `Content/` layer
  (`CheckoutContentViewController` + the `Content/Components/` views) and the `Container/` layer
  (`PaymentSheetContainerViewController`, L1 bottom sheet, plus the custom bottom-sheet presentation
  stack `BottomSheet{Geometry,Layout,PresentationAnimator,PresentationController,PresentationStyle,TransitioningDelegate}.swift`
  and the pure sizing helper `SheetSizingMath.swift`). Dependency is one-way
  `Container → Content → Theme`; this split is what makes L2 embedded a zero-rework addition.
  See `docs/superpowers/specs/2026-11-03-checkout-sdk-ui-redesign-design.md`.
- `Sources/SunbayCheckout/Core/AddressMetadata/` — the `AddressMetadataService` protocol + models +
  TTL/dedup cache (`AddressMetadataCache`) + HTTP adapter (`HTTPAddressMetadataService`) + the fail-soft
  `EmptyAddressMetadataService` default (no UIKit; full-mode address, protocol + UI + cache only this phase,
  not wired to real data).
- `Sources/SunbayCheckout/Core/CardBrand/` — card-brand rules (`CardRuleSet`, bundled + cached remote copy,
  `HTTPCardRulesService`, time-gated `CardRulesRefresher`). BIN recognition (`CardBinService`,
  `CardSchemeResolver`) is dormant by decision. The bundled rules come from `scripts/update-card-rules.sh`.
- `Sources/SunbayCheckout/Core/Localization/` + `Sources/SunbayCheckout/Resources/Localizations/{en,zh-Hans}.lproj/` —
  the i18n subsystem and its string resources (v1 ships en-US + zh-CN). See `docs/product-spec.md` §9.
- `Sources/SunbayCheckoutTestSupport/` — a public-API-only library target (scriptable service doubles + demo
  fixtures) shared by the e2e target and the Example app; depends on no internal types.
- `Example/SunbayCheckoutDemo/` — a Tuist-generated Xcode app (`Project.swift` + `Sources/` checked in;
  the generated `*.xcodeproj`/`*.xcworkspace`/`Derived/` are git-ignored). This is the SDK-consuming
  real-device/demo surface and the UI localization gate. It runs against the real backend only, in the
  `.dev` environment. `Example/ApplePayProbe/` remains the standalone PassKit probe.
- The merchant-style showcase app lives in the sibling `ios-checkout-sdk-showcase` repository (it creates real dev
  sessions); it is no longer part of this repo.
- `Tests/SunbayCheckoutE2ETests/` — a protocol-driven e2e target that runs on the host via `swift test`
  (no UIKit), alongside `Tests/SunbayCheckoutTests/`.

## 4. Testing & verification

- XCTest covering state machine, RSA encryption, idempotency/dedup, recovery. `swift test` must pass.
- First release verification: real dev-backend example app (orders created through the local dev server; full UI/state flow incl. COF) + Apple Pay
  **real-device probe** (capability → wallet sheet → token, no real backend). Real/sandbox
  end-to-end is a release gate after the backend is ready.
- Do not add tests beyond what is asked; when changing tested logic, update its tests.
- `../../web/checkout/showcase/sdk-for-ios` is a standalone showcase project and is **not** part of the SDK test run. Do not run its tests when
  testing the SDK. Run them only when `ios-checkout-sdk-showcase` itself changed, or when an SDK change affects what it consumes.

## 5. Git conventions

- Standalone git repo, default branch `main`. **Do not develop directly on
  `main`**; open `feature/<scope>`, `fix/<scope>`, or `chore/<scope>` branches
  per team conventions.
- Do not commit unless the user explicitly asks; when committing, `git add`
  precise files — **never `git add .`**.
- Files that may contain secrets (`.env*`, credentials, token-bearing npmrc)
  **must not be committed**.

## 6. External documents (maintained outside this repo)

- **Security & PCI explainer (DingTalk doc, Chinese, for compliance / product / business readers):**
  "Checkout iOS SDK 安全与 PCI 合规说明", in the owner's personal docs under `Projects/Checkout`.
  - URL: https://alidocs.dingtalk.com/i/nodes/ydxXB52LJq73XRO0t2qOO6GnWqjMp697
  - nodeId: `ydxXB52LJq73XRO0t2qOO6GnWqjMp697` (folder `Projects/Checkout`: `Obva6QBXJw9wmLvOs7qygm9qWn4qY5Pr`).
  - Keep it in sync with `docs/security-and-pci.md` and the code. Update it (do not create a copy) whenever any of
    these change: what card/wallet/secret data the SDK handles or retains, the public components and their
    exposure (`PaymentSheet`, `ExpressCheckoutElement`, `CardElement`), the data sent to the backend
    (`userDeviceInfo`, contacts, BIN lookup), `PrivacyInfo.xcprivacy`, cleanup rules, or the release gates / open
    decisions in its section 11. Add a row to its change log.
  - Update with the DingTalk `dws doc` tools (`+fetch` to read, `+update` to edit; load the `dingtalk-doc` skill).
    Known quirk: write verification reports `partial_success` because the service normalizes Markdown; fetch the
    document and compare content instead of retrying the write.
  - The repo copy stays English-only; the DingTalk doc is an external artifact and may be Chinese.
