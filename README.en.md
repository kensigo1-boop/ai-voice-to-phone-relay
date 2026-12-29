# AI Voice-to-Phone Relay (AIからの呼び鈴)

![AI voice to phone](branding/relay-illustration.png)

[Download Windows ZIP](downloads/AI-Voice-to-Phone-Relay-0.6.5-preview1-win-x64.zip) | [日本語](README.md) | [Setup guide](Guide.html) | [Verification](REVIEW.md) | [AI booking instructions](AI-REQUEST.md)

**Public preview 0.6.5-preview1** — a Windows prototype that relays an AI voice conversation on your PC to your own iPhone through Linphone. Start an immediate call or schedule a call, optionally with a purpose. This is an independent personal project, not an official product of any AI or phone service.

**Scope: VoIP audio relay via Linphone and your own SIP accounts. This is not a public switched telephone network (PSTN) service and cannot dial or receive ordinary landline or mobile telephone numbers.**

For setup, extract the ZIP and open `Guide.html` in your browser. GitHub displays the HTML source rather than the rendered guide.

## Tested scope

| Feature | Status |
|---|---|
| Dots | Immediate and scheduled iPhone calls and two-way speech confirmed in the author's environment. Purpose reached voice but the required first utterance is not guaranteed. |
| Muse Web | Purpose-free immediate and scheduled iPhone calls and two-way speech confirmed in the author's environment. The immediate call ended from the iPhone without a false warning. Purpose-message bookings are unverified. |
| ChatGPT Web | Start control and empty composer detected; live calls unverified. |
| Other computers and SIP accounts | Untested. |
| One-booking delegation, no-answer hangup, first utterance | Simulated checks only or not guaranteed in live use. |

Start with a practice run with no purpose and no retry. Do not rely on this preview as your only alarm or for critical communications.

## Requirements

- Windows 11 x64, .NET Framework 4.8, Chrome 120+
- [Linphone Desktop and iPhone app](https://www.linphone.org/en/download/) (desktop UI in English; target version 6.2.5, separate SIP accounts for PC and your iPhone)
- [Voicemeeter Banana](https://vb-audio.com/Voicemeeter/banana.htm), including its VAIO/AUX virtual devices and B1/B2 buses. Separate VB-CABLE is not needed for this routing.
- Your own account and voice access for the selected AI service.

Third-party applications, drivers and accounts are not bundled. Use official installers and respect their terms. Leave your everyday Chrome profile and default Windows audio devices unchanged.

## Getting started

1. Extract the complete Windows ZIP. Keep **AsaCall.exe**, **extension/** and Guide.html together.
2. Run AsaCall.exe, choose **Open call profile**. In that dedicated Chrome profile navigate to chrome://extensions. Enable developer mode only if you agree to it, and choose **Load unpacked**. Select the **extension** folder that directly contains manifest.json. Do not install in your everyday Chrome profile.
3. In Linphone Desktop Contacts, save exactly one SIP address for your own iPhone and leave the contact details open. Select **Find candidates** in the helper. Start with practice. For live calls, choose the saved contact (not the practice or history entry) and personally confirm the address and allow calling.
4. Enter the extension ID in the helper and, after connecting, paste the session key into the extension. Keep the key local; do not send it to anyone or paste it into AI chat. Verify microphone and tab-sharing permissions.
5. Follow the [setup guide](Guide.html), verify the audio routes, then run practice. Only test a real call to your own device while present and able to answer.

| Direction | Route |
|---|---|
| iPhone to AI | Linphone PC output → Voicemeeter Input (VAIO) → B1 only → dedicated Chrome microphone Voicemeeter Out B1 |
| AI to iPhone | AI tab → extension output Voicemeeter AUX Input → B2 only → Linphone PC microphone Voicemeeter Out B2 |

Keep the PC awake, the selected AI tab, dedicated Chrome, Linphone, helper and Voicemeeter running. Do not run another version or relay at the same time. This is an unsigned personal preview; do not disable security protection or bypass warnings.

## Related projects

- [Sora Voice Room Simple](https://github.com/kensigo1-boop/sora-voice-room-simple): tab-to-tab voice relay without an additional audio driver.
- [Otono Watashibune Lab](https://github.com/kensigo1-boop/otono-watashibune-lab): virtual microphone output and multi-AI voice conversation experiments.

## Source, testing and licence

On Windows run `build.cmd`. Run `build.cmd test` (Node.js 24) for offline simulations and `build.cmd test-http` for the local HTTP fixture. See [verification](REVIEW.md) for the tested scope.

Author: Sora. Original code, documentation, icon and illustration: [CC0 1.0 Universal](LICENSE). Third-party software, services, trademarks and audio are not included in this dedication. Confirm that automatic UI operation and audio relay are allowed under each service's terms; do not use automation if uncertain. No warranty or support commitment.

Future improvements: independent environment testing, simpler pairing and safe local key handoff, purpose-message and opening speech reliability. **Automated pairing is not included in this preview.**
