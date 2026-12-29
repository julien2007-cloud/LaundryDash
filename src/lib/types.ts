export type Role = 'student' | 'rider' | 'laundry';
export type OrderStatus =
  | 'requested' | 'no_rider' | 'placed' | 'picked_up' | 'at_laundry' | 'weight_check' | 'reweigh' | 'disputed'
  | 'priced' | 'washing' | 'ready' | 'returning' | 'delivered' | 'cancelled';
export type TripStatus = 'offering' | 'accepted' | 'collected' | 'done' | 'no_rider' | 'cancelled';
export type Channel = 'mobile_money' | 'bank_transfer';
export type Point = { lat: number; lng: number };
export type Place = Point & { name: string };
export type Item = { item_id: number; category_id: number; name: string; quantity: number; ordered_quantity: number };
export type ClothingItem = { id: number; category_id: number; name: string; estimated_kg: number };
export type Category = { id: number; name: string; items: ClothingItem[] };

export type Settings = {
  weight_limit_percent: number; require_verified_student: boolean; require_student_email: boolean; student_email_domains: string[];
  max_pickup_km: number; online_payments: boolean; test_payments: boolean;
};
/** What someone proves who they are with. Only students have a student ID. */
export type IdType = 'student_id' | 'ghana_card';
export type Profile = {
  /** Everyone who orders has the role 'student'. `is_student` is false for people who don't study here. */
  id: string; role: Role; is_student: boolean; full_name: string; phone: string; room: string; receipt_email: string | null;
  /** A confirmed address for a forgotten password. */
  recovery_email: string | null;
  /** They said yes to discount alerts on their phone. */
  offers_on_phone: boolean;
  /** Set while the founders have stopped this account from starting anything new. */
  on_hold_at: string | null; on_hold_note: string | null;
  /** The pickup place: a hall, or an own address when it is private. */
  hostel: Place & { id: string; is_private: boolean } | null;
  verification: { status: 'incomplete' | 'pending' | 'approved' | 'rejected'; note: string | null; student_number: string; id_type?: IdType; email: string | null; email_verified_at: string | null } | null;
};
/** The average of all ratings. */
export type Rating = { stars: number | null; count: number };
/** One service a laundry offers. The first, with no id, is wash and fold at the laundry's own price. */
export type Package = { id: string | null; name: string; price_per_kg: number; wash_minutes: number };
/** What a customer pays now, and the price without a discount. */
export type Service = Package & { full_price_per_kg: number };
export type OpenLaundry = Point & {
  id: string; name: string; price_per_kg: number; full_price_per_kg: number; wash_minutes: number; transport_fee: number; riders_online: number;
  address: string; gps_address: string; opens_at: string | null; closes_at: string | null; open_days: number[];
  photos: string[]; packages: Service[]; rating: Rating;
  /** Already taken off every price above. */
  discount: { percent: number; ends_at: string } | null;
};

export type LaundryStatus = 'draft' | 'pending' | 'active' | 'rejected' | 'closed';
export type SetupStep = 'details' | 'prices' | 'photos' | 'documents' | 'identity' | 'payout';
export type LaundrySetup = {
  laundry: {
    id: string; name: string; phone: string; address: string; gps_address: string; lat: number | null; lng: number | null;
    status: LaundryStatus; price_per_kg: number | null; transport_fee: number; wash_minutes: number;
    opens_at: string | null; closes_at: string | null; open_days: number[];
  };
  private: {
    owner_name: string; tax_number: string; payout_channel: Channel | null; payout_provider: string;
    payout_name: string; payout_number: string; note: string | null;
  };
  /** The file name of each uploaded document, by kind. */
  documents: Record<string, string>;
  required_documents: string[]; photos: string[]; packages: Package[]; missing: SetupStep[];
  commission_percent: number; commission_on_transport: boolean;
};

export type Order = {
  id: string; order_number: number; status: OrderStatus; room: string; price_per_kg: number;
  /** Already taken off price_per_kg. 0 without a discount. */
  discount_percent: number;
  weight_limit_percent: number; estimated_kg: number; estimated_price: number;
  /** The range the student was shown. */
  estimated_low: number; estimated_high: number;
  count_sent_at: string | null; count_confirmed_at: string | null; final_kg: number | null; final_price: number | null;
  paid_at: string | null; wash_started_at: string | null; wash_ends_at: string | null;
  /** What the customer wrote for the rider and the laundry. */
  note: string;
  /** Why the founders cancelled it. */
  cancel_note: string | null;
  rating: { laundry: number; rider: number | null; comment: string } | null;
  /** Only for the customer, when we owe them money back. */
  refund: { amount: number; sent: boolean } | null;
  placed_at: string | null; delivered_at: string | null; created_at: string; laundry_id: string;
  package_name: string; package_id: string | null; transport_fee: number; service_amount: number | null;
  /** Only the laundry gets these. */
  commission_percent?: number; commission_on_transport?: boolean; commission_amount?: number | null; laundry_amount?: number | null;
  items: Item[]; laundry: Place & { id: string; phone: string; wash_minutes: number }; hostel: Place;
  student: { name: string; phone: string } | null;
  weighing: { kg: number; photo: string; at: string; attempt: number } | null;
  /** A payment was started in the last half hour and Paystack has not said how it ended. */
  payment_started?: boolean;
  payment_channel: Channel | 'other' | null; asked_riders: number; offer_expires_at: string | null;
  trip: {
    id: string; kind: 'pickup' | 'return'; status: TripStatus; arrived_at: string | null; collected_at: string | null;
    done_at: string | null; rider_id: string | null; rider_name: string | null; rider_phone: string | null; rider_photo?: string | null;
  } | null;
};

export type Offer = {
  id: string; kind: 'pickup' | 'return'; expires_at: string; order_number: number; hostel: string; place?: Point | null; room: string;
  student: string | null; items: Item[]; asked_riders: number;
};
export type Trip = {
  id: string; kind: 'pickup' | 'return'; status: 'accepted' | 'collected'; arrived_at: string | null;
  order_number: number; hostel: Place; room: string; student: string | null; student_phone: string | null; note: string;
  items: Item[]; count_sent: boolean; count_confirmed: boolean;
  /** Only on a return trip: when the order was collected from the student and dropped at the laundry. */
  picked_up_at?: string | null; dropped_at?: string | null;
};
/** The part of a trip that says where the rider goes. */
export type RouteTrip = Pick<Trip, 'id' | 'kind' | 'status' | 'arrived_at' | 'order_number' | 'hostel'>;
export type RiderHome = {
  vehicle?: Vehicle | null;
  is_online: boolean; is_paused: boolean; setup_done: boolean; laundry: Place & { phone: string }; trips_today: number; offers: Offer[]; trips: Trip[];
};
export type ChatMessage = { id: number; mine: boolean; body: string; at: string; seen: boolean };
/** The other person's number and photo come only while the trip is on. */
export type Chat = {
  order_number: number; open: boolean; with_rider: boolean; name: string | null; phone: string | null; photo: string | null; messages: ChatMessage[];
  /** One of the two stopped the messages. */
  stopped: boolean; stopped_by_me: boolean;
};
export type UnreadChat = { trip_id: string; order_id: string; order_number: number; name: string; unread: number };
export type Vehicle = 'motorbike' | 'car' | 'bicycle' | 'foot';
export type RiderFile = 'photo' | 'ghana_card_front' | 'ghana_card_back' | 'licence' | 'insurance' | 'courier_licence';
export type RiderStep = 'photo' | 'card' | 'travel' | 'emergency';
/** Seen only by the rider, their laundry and the founders. */
export type RiderPrivate = Record<Exclude<RiderFile, 'photo'>, string | null> & {
  ghana_card_number: string; plate_number: string; emergency_name: string; emergency_phone: string; emergency_relation: string;
};
export type RiderSetup = RiderPrivate & {
  photo: string | null; vehicle: Vehicle | null; done: boolean; laundry: string | null; missing: RiderStep[]; courier_required: boolean;
};
export type RiderTrip = { trip_id: string; order_id: string; order_number: number; kind: 'pickup' | 'return'; status: 'accepted' | 'collected'; hostel: string; student: string | null };
export type LaundryRider = {
  id: string; name: string; phone: string; photo: string | null; vehicle: Vehicle | null; setup_done: boolean; is_online: boolean; is_paused: boolean; joined_at: string;
  trips_today: number; trips_week: number; current: RiderTrip[];
};
/** The laundry's riders who are on a trip. `place` is null until the rider's phone has sent one, `minutes` is until they are at the laundry. */
export type LaundryMap = {
  laundry: Place;
  riders: { id: string; name: string; phone: string; vehicle: Vehicle | null; trips: RouteTrip[]; place: Point | null; updated_at: string | null; minutes: number | null }[];
};
/** The rider on their way to the student. */
/** `seconds_ago` is how old the place was when the server sent it, and `seen_at` turns that into this phone's own time. */
export type RiderOnMap = Point & { seconds_ago: number; seen_at: number; vehicle: Vehicle | null; minutes: number | null; other_stop_first: boolean };
export type RiderInvite = { id: string; name: string; phone: string; code: string; expires_at: string; usable: boolean };
export type LaundryRiders = { riders: LaundryRider[]; invites: RiderInvite[] };
export type RiderDetails = LaundryRider & {
  details: RiderPrivate | null; recent: (Omit<RiderTrip, 'status'> & { done_at: string })[] };
export type LaundryOrder = {
  id: string; order_number: number; status: OrderStatus; student_name: string | null; item_count: number;
  paid_at: string | null; final_kg: number | null; final_price: number | null; wash_ends_at: string | null;
  trip_status: TripStatus | null;
};
/** Money in pesewas. Days run from midnight to midnight in Ghana, and look like 2026-12-25. */
export type LaundrySales = {
  today: string; day: string;
  days: { day: string; orders: number; students_paid: number; commission: number; laundry_gets: number }[];
  month: { orders: number; laundry_gets: number };
  /** The paid orders of `day`. */
  orders: { id: string; order_number: number; student_name: string | null; paid_at: string; final_kg: number; laundry_amount: number }[];
  /** The laundry's share. `sent` counts what Paystack sent by itself too. `owed` is below zero when the laundry has to give money back. */
  balance: { earned: number; sent: number; by_paystack?: number; owed: number };
  payouts: { id: string; amount: number; note: string; created_at: string }[];
};
export type LaundryRatings = Rating & { ratings: { order_id: string; order_number: number; stars: number; comment: string; created_at: string }[] };
export type Alert = { id: string; title: string; message: string; order_id: string | null; link: string | null; read_at: string | null; created_at: string };
export type ProblemKind = 'missing' | 'damaged' | 'late' | 'count' | 'payment' | 'behaviour' | 'chat' | 'account' | 'other';
export type Problem = { id: string; kind: ProblemKind; message: string; answer: string | null; answered_at: string | null; created_at: string; order_number: number | null };
export type Contact = { phone: string; whatsapp: string; email: string };
export type LaundryHome = {
  laundry: { id: string; name: string; status: LaundryStatus; is_open: boolean; price_per_kg: number | null; wash_minutes: number };
  riders_online: number; orders: LaundryOrder[];
  discount: { percent: number; starts_at: string; ends_at: string; told: number; orders: number } | null;
};
