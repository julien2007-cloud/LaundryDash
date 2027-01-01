# Laundry Express

One phone app for students, other customers, riders and laundries. Built with Expo (React Native), TypeScript and Supabase.

## Put it on a phone

You need a computer with [Node.js](https://nodejs.org) 22.13 or newer, and the Expo Go app on the phone, from the Play Store or App Store.
The app uses Expo 58, so Expo Go must be version 58. An iPhone needs iOS 16.4 or newer.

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

It shows every laundry, order, rider, customer and payment, and it is where you approve laundries and customers (by
student ID or Ghana Card), decide a disputed weight, answer reports, add halls and change the rules. Everything you change is kept under History.

- **Reports:** what people send from Help in the app. You answer each one once, and they get an alert.
- **An order that can't go on:** open it and choose Cancel the order. If it was paid, it shows under Money until you refund it in Paystack and tap "I sent it back".
- **Someone who breaks the rules:** open the person or the laundry and put the account on hold. They see your reason.
- **Money for laundries:** Money shows what you owe each one. Send it yourself, then tap "I paid them" so the laundry sees it under Sales.
- **How people reach you:** fill in a phone number, WhatsApp and email under Rules. They show on the Help page in the app.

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

### How customers join

- **Students** choose their campus and hall or hostel, and a student ID or Ghana Card. They can also have to confirm their university email, see below.
- **Everyone else** signs up with "I'm not a student" and a Ghana Card. They choose a hall, or write their own address and set its place on the map. The rider and the laundry of an order see that address, and so do you on the admin website. It must be within `max_pickup_km` of the laundry.

You approve the ID of both on the admin website. In the database both have the role `student`, and `profiles.is_student` tells them apart.

### Student email

A student gets a 6-digit code at their university address: `@st.ug.edu.gh` (Outlook), `@upsamail.edu.gh` or `@st.gimpa.edu.gh` (both Gmail). It is off until you set it up:

1. Make a Gmail address for the business and turn on 2-Step Verification. Then make an app password at https://myaccount.google.com/apppasswords.
2. In Supabase, open Edge Functions, Secrets, and add `MAIL_USER` (the Gmail address) and `MAIL_PASSWORD` (the app password).
3. Run `npx supabase functions deploy student-mail --use-api --no-verify-jwt`.
4. On the admin website, under Rules, turn on "Students confirm their student email".

From then on, new students confirm their email before they send their ID. Students you already approved are not asked.
Other mail services work too: set `MAIL_HOST`, `MAIL_PORT` and `MAIL_FROM`. Supabase blocks ports 25 and 587.
For another university, add its ending to `student_email_domains` in `app_settings`.

### Forgotten passwords

Someone who confirmed a student email, or added an email under Account, gets a code there from "Forgot your password?". This uses the
same `MAIL_USER` and `MAIL_PASSWORD` as above, and one more function:

```
npx supabase functions deploy account --use-api --no-verify-jwt
```

For someone without an email, call the number on the account first, then make a code on the admin website, on that person's page.
It works for one hour, on the same "Forgot your password?" page.

### Discounts

A laundry gives a discount from its first page: 5% to 70% off its washing prices, for a few hours, today, or up to a week. Pickup and
return never change. An order keeps the price it was placed at. The commission is taken from the discounted price.

Every customer who could order from that laundry gets an alert in the app, at most once a day from each laundry. The alert goes away when
the discount ends. It only pops up on a phone after the customer turns on "Discount alerts on this phone", because the app stores
don't allow offers without a yes.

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
`max_trips_per_rider`. Keep `test_payments` false on the live project: when true, customers can mark orders paid for free.

These `app_settings` columns hold the other rules:

| Setting | Starts as | What it does |
| --- | --- | --- |
| `commission_percent` | 8 | What Laundry Express keeps from every order |
| `commission_on_transport` | true | true takes it from the full amount paid, false only from the washing |
| `require_approved_laundry` | true | false lets a laundry open as soon as its setup is complete |
| `require_courier_licence` | false | true makes the courier licence required for new riders on a motorbike or in a car |
| `max_pickup_km` | 10 | How far an own address may be from the laundry. Halls have no limit |
| `require_student_email` | false | true asks new students to confirm their university email |
| `student_email_domains` | st.ug.edu.gh, upsamail.edu.gh, st.gimpa.edu.gh | The email endings that count as a student email |
| `online_payments` | false | true takes payments with Paystack |
| `required_documents` | six documents | The environmental permit and VAT certificate are optional |

A change starts right away, and orders already placed keep their commission. If an approved laundry changes its documents, tax number or payout
details, it closes until you approve it again. Prices, packages, hours and photos can change at any time.

## How the price stays fair

Before weighing, the student sees a range: our estimated weight minus and plus 15%, times the price per kg, plus
transport, rounded outward to whole cedis. The exact price replaces it after weighing.

The laundry enters a weight and a photo of the scale, never a price. Inside or below the range, the student
pays for the actual weight. Above it, the student approves it or asks for one re-weigh, and after that you decide.

## Payments

Customers pay with [Paystack](https://paystack.com/gh): mobile money, bank transfer or card. It is off until you set it up:

1. Make a Paystack account. It starts in test mode, which takes no real money.
2. In Paystack, under Settings, API Keys & Webhooks, copy the **test secret key** (`sk_test_…`). In Supabase, open Edge Functions, Secrets, and add it as `PAYSTACK_SECRET_KEY`. Never put it in this repository, in `.env.local` or in a chat.
3. Run `npx supabase functions deploy paystack --use-api --no-verify-jwt`.
4. On the same Paystack page, set the test webhook URL to `https://YOUR-PROJECT.supabase.co/functions/v1/paystack`.
5. On the admin website, under Rules, turn on "Take payments with Paystack".

To take real money, Paystack must first approve your business. Then:

1. Run `npx supabase functions deploy paystack --use-api --no-verify-jwt`, so the newest version is online.
2. In Paystack, set the **live** webhook URL to the same address as in step 4 above. The live one is separate from the test one.
3. In Supabase, open Edge Functions, Secrets, and replace `PAYSTACK_SECRET_KEY` with the live **secret** key (`sk_live_…`). The app never uses the public key.
4. On the admin website, open Rules. It says which key is saved. Turn on "Take payments with Paystack" and turn off "Test payments".

For a cheap first try, set your own laundry to GH₵1 per kg with no transport fee, place one order and pay it. Refund it in Paystack if you
like. To go back to pretend money, save the test key again. Payments made with the test key are marked Test on the admin website and are
never part of what you owe a laundry, but the totals on Today, Money and Sales do count them.

How it works: the `paystack` function makes a row in `payments` and opens Paystack's page. When Paystack says someone paid,
the function asks Paystack again by itself, then calls `mark_paid`, which checks the amount and currency. The app also asks
when the customer comes back, so an order gets paid even if the webhook is missing. If someone pays twice, the second
payment shows as "Refund this" on the admin website, and you refund it in Paystack.

Paystack keeps its fee before it pays you, so the fee comes out of your commission.

### Sharing out the money

With the **automatic split**, Paystack sends each laundry its share of a payment and you your commission. It uses a Paystack subaccount for
each laundry. Turn it on for one laundry at a time: on the admin website, open the laundry, choose Set it up under Automatic split, pick
the bank or network and check the name Paystack shows. It counts for payments that start after that.

- Paystack can send the share before the clothes are washed. If you refund a customer later, the Money page says the laundry owes you. Tap "They paid me back" when it is settled.
- If a laundry changes its payout details, its split pauses until you turn it on again.
- If Paystack refuses a split, or your commission is 2% or less, the customer can still pay. The money then comes to you.
- Test and live keys have their own subaccounts, so turn the split on again after you change from test to live.

For a laundry without the split, all of the money comes to you. Pay the laundry yourself, then save it on the Money page.

## The public website

`website/` holds a small website that only gives information. Nobody can order or sign up on it. It is plain files, so upload
that folder to any web host. The Privacy and Terms pages are made from the app's own: after changing those, run
`npm run website` and upload the folder again. To show how people can reach you, fill in the Contact part of
`website/index.html` and remove the word `hidden`.

## Before launch

- Use Paystack's live key, turn off `test_payments`, and make one small real payment yourself.
- You will hold ID cards of customers, riders and laundry owners, tax papers and payout details. Get advice on Ghana's Data Protection Act before you collect real ones.
- Phone numbers are not checked by text message, so someone could sign up with a number that isn't theirs. This needs a paid SMS account.
- Fill in your phone number, WhatsApp and email under Rules, and set up the email for forgotten passwords.
- The Terms and Privacy pages (`src/app/terms.tsx` and `src/app/privacy.tsx`) are a first draft. Have a lawyer in Ghana check them, and ask the Data Protection Commission about registering.
- Your own Android app: `npx eas-cli init` once, then `npx eas-cli env:push preview --path .env.local`, then `npx eas-cli build -p android --profile preview`. That makes an app file you can install on Android phones (see `eas.json`). For Google Maps in it, add a key first (see "Maps and routes"). Without one, it shows no map.
- Push alerts need an Expo project (`npx eas-cli init`), Firebase for Android and an Apple Developer account for iPhone. In Expo Go, screens update live but there are no alerts when the app is closed.
- Ask the Postal and Courier Services Regulatory Commission whether your laundries' riders need a courier licence.
- Riders share their location only while the app is open and the phone is unlocked. The app keeps the screen on during a trip. Sharing with the phone locked needs your own Android build.
- The store listings and final item weights still have to be written.

## Maps and routes

While a rider is on the way to a customer:

- The customer sees the rider move, the road left and the minutes. They get an alert when the rider is about 3 minutes away.
- The customer can turn on "Share my location". The rider then sees them on the map, during that trip and within 1 km of the pickup place.
- The laundry sees all its riders who are out.
- The rider taps "Start ride" and the map rides along: close up, turned the way they go, with the road, distance and minutes
  left. It goes on from the pickup to the laundry. After the last delivery, "Ride back" leads to the laundry the same way.
- The rider gets the next turn at the top of the map, with its street and distance, and hears it. They never have to leave the app. The voice is the phone's own, and is free.
- Both only work while the app is open on the phone that is sharing.

**Routes and riding times come from Google**, with live traffic. The app picks the shortest way, unless it takes over a third longer
than the quickest. The app asks the server function `route`, which asks Google, so the key is never in the app. To turn it on:

1. In Google Cloud, turn on billing for the project, and turn on "Routes API".
2. Make a new key. Limit it to "Routes API", with no app restriction, because our server uses it and not a phone.
3. In Supabase, open Edge Functions, then Secrets, and add it as `GOOGLE_ROUTES_KEY`. Never put it in the code or in `.env.local`.
4. Run `npx supabase db push --remote` and `npx supabase functions deploy route --use-api --no-verify-jwt`.
5. In Google Cloud, under "Routes API", "Quotas", limit the requests a day to 150 as well.

Google gives 5,000 of these a month for free, then asks $10 for 1,000. `use_route` in the database stops at 150 a day, and 60 a day for
one person, which is at most 4,650 a month. To allow more, change it there and in Google Cloud. Motorbikes get a car's roads,
because Google's own motorbike routes are free only 1,000 times a month.

**Without Google** (no key, no internet, or today's are used up) the phone works the way out itself, from a copy of the roads of Accra,
from Kasoa to Tema, in `src/lib/roads-data.json`. Those times don't know about traffic. Outside that area the app draws a dotted
straight line. When roads change, run `npm run roads`. For a campus in another city, change `AREA` in `scripts/roads.mjs` first, and
add its halls on the admin website. These roads are © OpenStreetMap contributors (Open Database License), so that name shows on the
map while they are used, and only then. An iPhone with Apple Maps always uses them, because Google allows its routes only on its own map.

Android phones show Google Maps. iPhones show Apple Maps, or Google Maps in your own build with a Google key. Expo Go needs no key.
For your own builds:

1. In Google Cloud, turn on "Maps SDK for Android" (and "Maps SDK for iOS" for iPhones). The routes need a second key, see above.
2. Make a key and limit it to that Maps SDK. Before you share the app, also limit it to the app id `com.laundryexpress.app` and the build's SHA-1 fingerprint. A copy from Google Play has another fingerprint, so add that one too.
3. Put it in `.env.local` as `GOOGLE_MAPS_ANDROID_KEY` (and `GOOGLE_MAPS_IOS_KEY`). `app.config.js` gives it to the build. For Expo's build service, run `npx eas-cli env:push preview --path .env.local` too. Never put a key in the code.

Google lists maps in phone apps without a "map ID" as free, with no limit. The app uses none, so keep it that way.

**In a browser** (`npx expo start`, then `w`), Google needs a second key, because a phone key doesn't work there. This is only for testing on a PC:

1. In Google Cloud, turn on "Maps JavaScript API".
2. Make another key. Limit it to that API and to the website `http://localhost:8081/*`.
3. Put it in `.env.local` as `EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY` and start the app again with `npx expo start -c`.

This one is not unlimited: Google gives 10,000 free map loads a month and wants billing turned on. Without billing, the map is
dark with "For development purposes only" over it. Without a key, the app in a browser says so where the map would be.

An Android build without a key shows no map.

## iPhone

The same code runs on iPhones. To try it for free, use Expo Go: the iPhone shows Apple Maps there, with our own roads and turns.

For Google Maps and Google's routes on an iPhone you need your own build:

1. Turn on "Maps SDK for iOS" in Google Cloud. Make a key, and limit it to that SDK and to the iOS app id `com.laundryexpress.app`.
2. Put it in `.env.local` as `GOOGLE_MAPS_IOS_KEY`, then run `npx eas-cli env:push preview --path .env.local`.
3. Run `npx eas-cli build -p ios --profile preview`. This needs a paid Apple Developer account. Expo builds it online, so a Windows PC is fine.

Check these on a real iPhone: the voice with the silent switch on, choosing a photo from the gallery, coming back from Paystack, and the map during a ride.

## For developers

```
src/app/         screens (student = everyone who orders, rider, laundry)
src/components/  shared design pieces and the map
src/lib/         Supabase connection, live updates, location, routes, photos
supabase/        tables, access rules, actions, server functions, sample data, tests
```

`npm run typecheck`, `npm run lint`, and `npm run test:db` (needs Docker: `npx supabase start`, then `npx supabase db reset`).
All order changes go through the functions in `supabase/migrations`.
