# Store accounts checklist

Start early: identity checks can take weeks. None of these can be completed by the codebase.

- [ ] Registered business, with its exact legal name and address
- [ ] D-U-N-S number for that business
- [ ] Company website on your own domain, and an email address on that domain
- [ ] Apple Developer Program, enrolled as an organization (paid, yearly)
- [ ] Google Play Console, organization account (paid, one time)
- [ ] Expo account for EAS Build (check the free plan limits before upgrading)
- [ ] Confirm the app identifier `app.flowdocs.mobile`, or choose one based on your domain.
      **It cannot change after the first store upload.**
- [ ] Confirm the product name is free to use as a trademark and as a store listing name
- [ ] Privacy policy and terms of service published at public addresses

## Sample device builds

After creating the Expo account:

```bash
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest build:configure
npx eas-cli@latest build --profile preview --platform android
```

iOS device builds also need the Apple account.
