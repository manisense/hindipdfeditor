# Privacy Policy — Hindi PDF Editor

**Last updated:** 28 December 2026
**App:** Hindi PDF Editor (`com.hindipdfeditor.app`)
**Developer:** Manisense
**Public URL:** `https://hindipdfeditor.com/privacy/`

## Summary

Hindi PDF Editor is a local-first Android app. You pick PDFs from your device, edit text, and export a new PDF. Core editing stays on your phone. Only content you explicitly submit to AI OCR or Translate is sent through our secured API: translation to Cloudflare Workers AI (Google Gemini as a backup), AI OCR to Google Gemini.

## Data we collect

We do not sell personal data. The app has no analytics SDK, advertising SDK, or account system. Our AI API processes submitted page images or detected lines transiently, and stores only an anonymous client hash plus daily document/page quota records. It does not log document content.

## Website analytics

The public website at `hindipdfeditor.com` may use Google Analytics after a Google Analytics measurement ID is configured. Google Analytics may process technical information such as page views, browser/device details, approximate location, and referral source. This does not change the Android app's local-first behavior.

## Data processed on your device

When you use the app, the following stays on your device unless you explicitly export or share a file:

- PDF files you open (read-only; exports are new files)
- Edits you make (text, masks, positions)
- Rasterized page images used for editing and on-device OCR

## Optional AI OCR and Translate

If you explicitly use **AI OCR** or **Translate**:

- AI OCR sends the current page image through `api.hindipdfeditor.com` to Google's Gemini API.
- Translate sends detected source-language lines, not the whole PDF, through the same service to Cloudflare Workers AI. If Workers AI fails or a line fails our checks, those lines go to Google's Gemini API instead.
- The Gemini API credential is held only as a server secret and is never shipped in the app.
- Gemini requests are made with response storage disabled. Cloudflare and Google still process submitted content under their applicable API terms and privacy practices.
- To stop misuse, the AI service counts characters per day against an anonymous app ID and a scrambled form of your network address that changes daily. These counts are deleted after about 8 days. Document content is not stored in our quota database or content logs.

You can use the full app without this feature; on-device OCR (ML Kit) works offline with no network call.

## Permissions

| Permission                                                               | Why                                                                                                                              |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Internet**                                                             | Optional AI OCR/Translate and user-requested downloads                                                                           |
| **All files access** (Android 11+) or **storage access** (older Android) | Optional. Lets the Files tab list the PDFs on your phone. Asked for only when you tap Allow access; the list stays on your phone |

The app asks for access to your files only when you tap Allow access in the Files tab, so it can list the PDFs on your phone. You can refuse and still open PDFs one at a time with Android's system document picker. You can turn the access off at any time in Android settings.

## Children's privacy

The app is not directed at children under 13. We do not knowingly collect data from children.

## Data retention

All document data is under your control on your device. Uninstalling the app removes app-private storage. Exported PDFs remain where you saved or shared them.

## Changes

We may update this policy. The in-app **About → Privacy policy** link will point to the latest version in the project repository.

## Contact

Issues and privacy questions: [support@hindipdfeditor.com](mailto:support@hindipdfeditor.com)
