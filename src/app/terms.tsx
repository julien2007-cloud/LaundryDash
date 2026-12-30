import { Legal, type Section } from '@/components/legal';

// A first draft in plain words. Have a lawyer in Ghana read it before the app opens to the public.
const SECTIONS: Section[] = [
  ['What Laundry Express does', 'Laundry Express connects you with laundries near campus. The laundry you choose washes your clothes, and its own riders collect them and bring them back. We run the app, take payments and help when something goes wrong.'],
  ['Your account', 'Use your real name, your own phone number and your own ID. Keep your password to yourself. Tell us in Help if someone else has used your account.', 'Riders must be allowed to ride or drive the vehicle they use. Laundries must be allowed to run their business.'],
  ['Ordering', 'Your order starts when a rider accepts it. List your clothes as exactly as you can, because your price range comes from that list. The rider does not count them. Check that the rider has your order number before you hand over the bag.', 'Empty your pockets, and tell the laundry in the note about anything that needs care.'],
  ['The price', 'Before you order you see a price per kg and a price range. The laundry weighs your clothes and sends a photo of the scale. If the exact price is above your range, you can ask for a new weighing, and if you still disagree we decide.', 'You pay the exact price after weighing. Washing starts once you have paid.'],
  ['Cancelling and money back', 'You can cancel for free until a rider has collected your clothes. After that, contact us.', 'If we cancel an order you have paid for, we send your money back.'],
  ['Lost or damaged clothes', 'Check your clothes when they come back and tell us about a problem as soon as you can, with a photo if possible. We look into it with the laundry and answer you in the app.'],
  ['Money for laundries', 'Laundry Express keeps a commission from each order. The app shows the laundry the commission and what it receives for every order. We send laundries their share to the account they gave us.'],
  ['Behaving well', 'Be polite to each other. Use phone numbers and messages only for the order. Don’t send anything illegal or hurtful, and don’t give a false weight, count or ID.', 'We can put an account on hold or close it when someone breaks these rules or puts others at risk. We tell you why.'],
  ['Maps', 'The app shows Google Maps on some phones. When you use it, Google’s own terms apply too: maps.google.com/help/terms_maps. Routes and minutes are estimates. Riders must follow the road signs and the law, and stop before using the phone.'],
  ['Changes', 'We may change these terms. If a change matters to you, we tell you in the app before it starts.'],
];
export default function Terms() {
  return <Legal title="Terms" sub="Last changed on 30 December 2026" sections={SECTIONS} />;
}
