# Laundry Dash

One phone app for students, riders and laundries. Built with Expo (React Native), TypeScript and Supabase.

## Put it on a phone

You need a computer with [Node.js](https://nodejs.org) 22, and the Expo Go app on the phone.

1. **Get the code ready:** open a terminal in this folder and run `npm install`.
2. **Make the database:** create a project at [supabase.com](https://supabase.com), then run:
   ```
   npx supabase login
   npx supabase link
   npx supabase db push --remote
   npx supabase config push
   ```
   `db push --remote` creates the tables and rules. `config push` turns on phone and password sign-in.
3. **Connect the app:** copy `.env.example` to `.env.local` and fill in the two values from your project's API keys page. Use the publishable key, never the secret one.
4. **Start it:** run `npx expo start` and scan the code with the phone.

For practice, load the sample hostels, laundries and accounts by adding `--include-seed` to `db push --remote`.
Every sample account uses the password `laundry123`, so never load them on the live project.

| Sample account | Phone |
| --- | --- |
| Student | 020 000 0142 and 020 000 0143 |
| Fresh Fold (laundry) | 020 000 0150 |
| Fresh Fold riders | 020 000 0160, 0161, 0162 |
| Campus Wash (laundry), its one rider | 020 000 0151, 020 000 0163 |

## Running the business

### The admin website

It shows every laundry, order, rider, student and payment, and it is where you approve laundries and students (by
student ID, or Ghana Card for those without one), decide
a disputed weight, add halls and change the rules. Everything you change is kept under History.

There are no accounts or passwords. Each founder has a private link, opened once in each browser. After that,
http://localhost:4000 opens straight away.

1. Make a link for each founder in the Supabase SQL editor. The name appears under History. The link is shown only once:

   ```sql
   select new_admin_link('Your name');
   ```

2. Run `npm run admin`, leave it open, and open the link.

Treat the link like a password: whoever has it sees every ID card and can approve laundries. Running `new_admin_link` again
with the same name makes a new link and stops the old one. `remove_admin_link('Your name')` stops it for good.

The website files hold no secret. The database checks the key on every request and refuses everyone else. To put it online,
`npm run admin:build` writes it to `dist/admin`, which any web host can serve over https. Then put the new address in place
of `http://localhost:4000` in each link.

### How laundries and riders join

Laundries sign up in the app with "I run a laundry" and fill in their own setup. Each laundry adds its own riders under
My riders and gives them a 6-digit code, which works for 7 days and stops after 5 wrong tries. The rider signs up with
"I'm a rider", enters the code, and adds a photo, their Ghana Card, how they travel and an emergency contact before going
online. Nobody approves riders: the laundry is told to check the details, and can pause or remove the rider.

### The same from the SQL editor

```sql
select approve_laundry('020 000 0150');       -- the phone they sign in with
select reject_laundry('020 000 0150', 'The tax certificate is not readable.');
select make_rider('020 000 0160', 'Fresh Fold'); -- optional: links a rider without a code or the setup
select approve_student('020 000 0142');
select settle_dispute(482, 3.2);              -- order number, the weight to charge for
select * from laundry_earnings;               -- per month: students paid, our commission, what each laundry gets (in pesewas)
```

`app_settings` also has `require_verified_student`, `offer_seconds` (time to answer a request) and
`max_trips_per_rider`. Keep `test_payments` false on the live project: when true, students can mark orders paid for free.

These `app_settings` columns hold the rules for laundries and riders:

| Setting | Starts as | What it does |
| --- | --- | --- |
| `commission_percent` | 8 | What Laundry Dash keeps from every order |
| `commission_on_transport` | true | true takes it from the full amount paid, false only from the washing |
| `require_approved_laundry` | true | false lets a laundry open as soon as its setup is complete |
| `require_courier_licence` | false | true makes the courier licence required for new riders on a motorbike or in a car |
| `required_documents` | six documents | The environmental permit and VAT certificate are optional |

A change starts right away, and orders already placed keep their commission. If an approved laundry changes its documents, tax number or payout
details, it closes until you approve it again. Prices, packages, hours and photos can change at any time.

## How the price stays fair

Before weighing, the student sees a range: our estimated weight minus and plus 15%, times the price per kg, plus
transport, rounded outward to whole cedis. The exact price replaces it after weighing.

The laundry enters a weight and a photo of the scale, never a price. Inside or below the range, the student
pays for the actual weight. Above it, the student approves it or asks for one re-weigh, and after that you decide.

## Payments

No provider is connected. To add one, start its checkout from the Pay screen (`src/app/student/order/[id].tsx`), save a
row in `payments` from server code, and call `mark_paid` when the provider confirms. `mark_paid` checks the amount and
currency, and can only be called with the secret key.

The app works out what each laundry is owed but does not send it. Until a provider is connected, pay laundries yourself
from `laundry_earnings` and the payout details in `laundry_private`.

## Before launch

- You will hold ID cards of students, riders and laundry owners, tax papers and payout details. Get advice on Ghana's Data Protection Act before you collect real ones.
- Phone numbers are not checked by text message, so someone could sign up with a number that isn't theirs. This needs a paid SMS account.
- There is no "forgot password" yet, for the same reason. Reset a password from Supabase, under Authentication.
- Android store builds need a Google Maps key, set through the `react-native-maps` plugin in `app.json`. Expo Go does not.
- Push alerts need an Expo project (`npx eas-cli init`), Firebase for Android and an Apple Developer account for iPhone. In Expo Go, screens update live but there are no alerts when the app is closed.
- Ask the Postal and Courier Services Regulatory Commission whether your laundries' riders need a courier licence.
- Riders share their location only while the app is open and the phone is unlocked. The app keeps the screen on during a trip. Sharing with the phone locked needs your own Android build.
- The privacy policy, store listings and final item weights still have to be written.

## Maps and routes

Routes and riding times are worked out on the phone, from a copy of the roads around Legon in `src/lib/roads-data.json`.
This is free and needs no account. The times are estimates and don't know about traffic. Outside that area the app draws a
dashed straight line. When roads change, run `npm run roads`; for another campus, change `AREA` in `scripts/roads.mjs` first.
The roads are © OpenStreetMap contributors (Open Database License), so keep that name on the maps.

## For developers

```
src/app/         screens (student, rider, laundry)
src/components/  shared design pieces and the map
src/lib/         Supabase connection, live updates, location, routes, photos
supabase/        tables, access rules, actions, sample data, tests
```

`npm run typecheck`, `npm run lint`, and `npm run test:db` (needs Docker: `npx supabase start`, then `npx supabase db reset`).
All order changes go through the functions in `supabase/migrations`.
