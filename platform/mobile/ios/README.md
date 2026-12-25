# COJAM QA for iPhone and iPad

This SwiftUI app uses the existing COJAM staging service. The QA bundle ID is
`app.cojam.daily.qa` in every build configuration. It requires iOS 16.4 or later.
There are no third-party native runtime dependencies.

## Run and verify

Open **Cojam.xcodeproj** in Xcode 16 or later, select the shared **Cojam** scheme
and choose an iPhone or iPad simulator. The sibling Package.swift only runs the
Foundation model, policy and resource tests.

From this directory on macOS, run

```sh
swift test
xcodebuild -project Cojam.xcodeproj -scheme Cojam -configuration Debug \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath DerivedData CODE_SIGNING_ALLOWED=NO build
```

The resulting `DerivedData/Build/Products/Debug-iphonesimulator/Cojam.app` runs
in Simulator. A physical device requires an Apple team, signing identity and a
provisioning profile. Linux can run the Swift tests. UI compilation and device
validation require the Apple SDK.

## App behavior

- The full COJAM experience starts at `/login?topics=1`. Sign in or choose the
  demo. The toolbar opens the native reader, navigates back, reloads the page
  and offers the system browser for passkeys. Browser sign-in stays in that
  browser. The app never copies credentials or cookies across contexts.
- **Daily** displays the five questions, their rules and the observation time.
  Swipe between cards or select a number. Save up to 100 questions for offline
  reading. Sharing includes a pinned public round link, question and rule.
  **Check result** on a saved question retrieves its archived round after
  closing. Confirmed answers and published briefings can appear independently
  for each market. Unconfirmed outcomes remain hidden.
  Predicting and account operations remain in the authenticated web experience.
- Public data comes from `/topics/round.json` and
  `/topics/round/world-YYYY-MM-DD.json` in an ephemeral, redirect-free,
  cookieless session. The last successful view and saved cards use file
  protection and are excluded from backup. Saved questions are device-local
  and remain visible across sign-outs. The reader displays the last refresh
  time when updates fail. No votes, user profiles or authentication tokens
  enter this file.
- Native text follows iOS app language (English, Korean, Japanese, Vietnamese).
  Web screens retain the site's own language selection. Native timestamps
  follow device time. Question text retains the time zone stated by COJAM.
- WebKit permits only the exact HTTPS QA origin in the main page. Third-party
  frame hosts follow the staging CSP. Off-site HTTPS links require a user tap
  and open outside the app. QR scanning requires iOS camera consent in a
  first-party main frame. There is no native JavaScript command bridge.

## Passkeys on an associated device

The default build advertises `CojamIOS/1`. It offers the browser handoff
while embedded sign-in can use the existing methods. To enable passkeys inside
WKWebView, first verify each prerequisite.

1. Register the QA App ID for the intended Apple team and enable Associated
   Domains. Provision with the correct App ID prefix.
2. Configure `QA_IOS_TEAM_ID` on staging. Verify that the HTTPS response at
   `/.well-known/apple-app-site-association` has a matching
   `webcredentials.apps` entry for the signed `<prefix>.app.cojam.daily.qa`.
   Verify that the Privy application enables passkeys for the QA origin and
   uses the matching relying-party domain.
3. In the signed device build set `COJAM_WEB_CREDENTIALS=YES` and the team.
   This activates `Cojam/Cojam.entitlements` and the compile condition in
   `Cojam/Build.xcconfig` together. A simulator never sends the additional
   `CojamPasskeys/1` capability hint. Server authentication must always
   verify the real Privy session independently of these client hints.
4. On a physical device, register from an existing verified test account,
   sign out and authenticate again. Compare the account and wallet before and
   after. Check cancellation and email fallback. Apple caches site association
   files. Validate the installed app against the current hosted response.

## Release checks

Exercise a compact iPhone, iPad split view, Dynamic Type, VoiceOver, all four
languages and a cold offline launch after saving a question. Validate the
wallet QR prompt and retry after denying permission. Confirm a new day leaves
older bookmarks intact and archived checks cannot overwrite the current day.

Before App Store submission, provision the production App ID and origin
separately. Validate account deletion, privacy disclosures, App Review access
and age, regional, wallet and rewards requirements with the product owner.
This project targets internal QA only.


## Privacy review

The native target uses system frameworks. It requests camera access only for
the in-page QR scanner. Its current source has no direct access to restricted
file timestamps, system boot time, disk space, active keyboards or user
defaults. Review the privacy report of the signed Xcode archive, required
reason APIs, SDK manifests and the embedded web service’s account and wallet
data flows together before submitting privacy answers or adding new SDKs.
