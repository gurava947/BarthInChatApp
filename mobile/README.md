# INChat Mobile

The native client uses Expo SDK 54 and React Native. Install dependencies from this directory, then run `npm run env:sync` to copy only the Supabase URL and publishable key from the repository's root `.env.local` into the ignored `mobile/.env.local` file. The script never prints key values.

Set `EXPO_PUBLIC_API_URL` in `mobile/.env.local` to the local API origin before using API-backed features. Android emulators can reach the host machine at `http://10.0.2.2:3005`; iOS simulators use `http://localhost:3005`. A physical device needs the computer's LAN address and a server bound to a reachable interface.

Start the API from the repository root with `npm run dev:server`, then start Expo with `npm start` from `mobile/`. Use `npm run typecheck`, `npx expo-doctor`, and `npx expo export --platform web` for local checks.

The current native implementation provides Supabase email/password sign-in and sign-up, password-reset email requests, TOTP verification when required, and native session persistence through Expo SecureStore. Web preview sessions are memory-only.

The native inbox and chat API/socket integration are not implemented yet. The main app still stores its data in local SQLite and local uploads; the Supabase data migration has not been applied, end-to-end encryption is not implemented, and no Android/iOS device test or production deployment has been completed.
