# Verification / 検証結果

Public preview 0.6.5-preview1: extension 0.6.5.4 (Fix4), Windows helper 0.6.5.5 (Fix5). Cosmetic rebrand only; no pairing automation. Tested 2026-12-29 on the author's Windows 11/Chrome/Linphone + iPhone environment.

- Extension automated tests: 312 passed. Windows synthetic/HTTP checks: 439 passed. No failures. These are mock/fixture checks, not 751 real calls.
- Dots: author environment immediate/scheduled iPhone call and two-way speech. A scheduled purpose appeared in voice after other conversation rather than as the first utterance. New-brand immediate call confirmed.
- Muse Web: immediate call connected via Linphone to iPhone. Scheduled call: processing began within 0.005s of target, dial request at +2.214s, ringing at +2.701s; two-way speech confirmed by author. On handset hangup, previous helper flagged an error despite normal ending. Fix5 immediate call ended from handset without warning. Scheduled Fix5 ending still unverified.
- ChatGPT Web: start control and empty composer detected, real call not verified.
- Other systems, other recipients/accounts, automatic purpose on Muse/ChatGPT, unattended start, first utterance reliability, no-answer recovery, delegated real calls: unverified.
- Safety: no automatic retry when proof is lost. Only a registered contact's verified single SIP address is usable for actual calls. History never authorizes dialing. Stop and manually check both call sides if a warning occurs.

作者環境以外での動作は未確認です。一般向け公開は完成品の動作保証ではありません。実際の通話は本人の端末で確認し、警告時はLinphone・AI・音声共有の状態を手動で確認してください。
