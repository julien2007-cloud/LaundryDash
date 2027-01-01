import { Legal, type Section } from '@/components/legal';

// A first draft in plain words. Have someone who knows Ghana's Data Protection Act read it before the app opens to the public.
// Keep it true: change it when the app starts to collect or share something else.
const SECTIONS: Section[] = [
  ['What we keep about everyone', 'Your name, phone number, password in a form nobody can read, the alerts we sent you, the messages you wrote, and any problems you reported. If you add an email address, we keep that too.'],
  ['What we keep about customers', 'Your hall or pickup address, your student ID or Ghana Card number and photos of it, your student email, your orders and what you paid. We never see your card or mobile money PIN.', 'If you turn on “Share my location” on an order, that rider sees your location during that trip, while the page is open. We keep only your last place, and delete it when you turn it off or the trip moves on.'],
  ['What we keep about riders', 'Your photo, Ghana Card, vehicle papers and an emergency contact. We use your location while you are on a trip, so the customer and your laundry can see where you are.'],
  ['What we keep about laundries', 'Your business details and documents, photos of the laundry, your payout account and your sales.'],
  ['Who sees it', 'The laundry and rider on your order see your name, pickup place, clothes list and note. The rider and the customer see each other’s phone number while a trip is on. A laundry sees its own riders’ details.', 'The people who run Laundry Express can see everything above except your password, to check IDs, solve problems and pay laundries. We read messages only when someone reports them.', 'Ratings: customers see only a laundry’s average. The laundry and we see each rating and comment.'],
  ['Companies that work for us', 'Supabase stores the app’s data. Paystack handles payments, and gets a laundry’s name and payout account so it can send the laundry its share. Google sends our emails with codes and draws the map on Android phones. Google also works out the rider’s way and minutes, and gets the rider’s place and the stops for that, without names. On iPhones, Apple or Google draws the map. Whoever draws the map knows which area is on your screen, but we don’t give them your name. Google’s privacy policy is at policies.google.com/privacy. Expo delivers alerts to phones. We don’t sell your details, and we don’t show ads from other companies.'],
  ['Discount alerts', 'When a laundry gives a discount, customers see it in the app and under Alerts. It only pops up on your phone if you turn that on. You can turn it off again under Account.'],
  ['How long we keep it', 'Alerts go away after 90 days. The rest stays while you have an account.', 'You can delete your account in the app, under Account. Your ID photos, address and contact details go with it. Past orders stay with the laundry without your name, because it needs them for its records.'],
  ['Your rights', 'Under Ghana’s Data Protection Act, 2012 you can ask what we keep about you, have mistakes put right, and object to how we use it. Contact us in Help. You can also complain to the Data Protection Commission.'],
];
export default function Privacy() {
  return <Legal title="Privacy" sub="Last changed on 30 December 2026" sections={SECTIONS} />;
}
