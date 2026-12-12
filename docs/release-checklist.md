# Before selling FlowDocs

What is left needs your accounts, your money or your decisions.

## Server and services
- [ ] Domain name and a server, then follow [deploy.md](deploy.md)
- [ ] Mailbox or mail service for invitations and password resets (SMTP)
- [ ] Backups copied off the server, and one restore practised
- [ ] Uptime monitor
- [ ] Google sign-in client, if companies will send from Gmail (Google reviews the app first)
- [ ] A mail provider that can post received messages, if bills should arrive by email

## Money and law
- [ ] Plans and prices, entered in the operator console
- [ ] Bank details for transfers; switch on `FLOWDOCS_BILLING_ENABLED`
- [ ] Privacy policy and terms of service, checked by a lawyer (none are written)
- [ ] Decide how long closed companies' data and backups are kept
- [ ] Tax invoicing duties for your own subscriptions, and FBR digital invoicing if it applies

## Phone apps
- [ ] Confirm the app ID `app.flowdocs.mobile` (it cannot change after publishing)
- [ ] Apple Developer and Google Play accounts
- [ ] Expo project (`eas init`) and the server address for release builds:
      `eas env:create --environment production --name EXPO_PUBLIC_API_URL --value https://your-domain`
      Without it a release build tries to reach the developer's own computer.
- [ ] Try every screen on a real Android phone and iPhone: camera scan, PDF upload, push notices
- [ ] Replace the placeholder app icon if you have a logo
- [ ] Store listings, screenshots, privacy forms and a demo account for reviewers
- [ ] A public page explaining how to delete an account (Google Play asks for its address)

## Not built
- Online card or wallet payments (needs a provider such as Safepay or Paddle)
- AI extraction (reading uses OCR and rules; a paid AI service needs your approval)
- WhatsApp messages
- Text recognition for languages other than English

## How the phone apps behave without a network
They show the data last seen (kept for up to 7 days, removed on sign-out) and keep an unsent new
document until you press Save again. Nothing is sent automatically later. Saved data is inside the
app's private storage but is not separately encrypted. Set `FLOWDOCS_MIN_MOBILE_VERSION` to make
older app versions ask for an update.
