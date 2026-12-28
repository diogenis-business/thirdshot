export const SITE = {
  name: "ThirdShot",
  tagline: "Where every rally counts.",
  supportEmail: "hello@thirdshot.app",
};

export const TOURNAMENT_FORMATS = [
  {
    value: "SINGLE_ELIMINATION",
    label: "Single elimination",
    hint: "One loss ends the run. Fast and decisive.",
  },
  {
    value: "DOUBLE_ELIMINATION",
    label: "Double elimination",
    hint: "Winners and losers brackets with a grand final.",
  },
  {
    value: "ROUND_ROBIN",
    label: "Round robin",
    hint: "Every team plays every other team.",
  },
  {
    value: "POOL_PLAY",
    label: "Pool play + playoffs",
    hint: "Grouped round robin, then a knockout playoff.",
  },
] as const;

export const LEAGUE_FORMATS = [
  {
    value: "FIXED_DOUBLES",
    label: "Fixed-team league",
    hint: "Teams of two to four players stay together for a round-robin season.",
  },
  {
    value: "SINGLES",
    label: "Singles league",
    hint: "One player per team. Players play for themselves in a round-robin season.",
  },
  {
    value: "INTER_CLUB",
    label: "Inter-club league",
    hint: "Clubs enter teams that play other clubs. Teams apply with their club, the commissioner approves entries, and substitutes can come from other clubs.",
  },
] as const;

// Older leagues can still store ROUND_ROBIN. It runs the fixed-team round-robin
// flow, so it is shown as the matching live format.
export const LEGACY_LEAGUE_FORMATS = ["ROUND_ROBIN"] as const;

export const DIVISION_CATEGORIES = [
  { value: "DOUBLES", label: "Doubles" },
  { value: "MIXED", label: "Mixed doubles" },
  { value: "SINGLES", label: "Singles" },
] as const;

export const GENDERS = [
  { value: "ANY", label: "Open to all" },
  { value: "MENS", label: "Men" },
  { value: "WOMENS", label: "Women" },
  { value: "MIXED", label: "Mixed" },
] as const;

export const EVENT_TYPES = [
  { value: "OPEN_PLAY", label: "Open play" },
  { value: "SOCIAL", label: "Social" },
  { value: "CLINIC", label: "Clinic" },
  { value: "FUNDRAISER", label: "Fundraiser" },
  { value: "OTHER", label: "Other" },
] as const;

export const CLUB_STAFF_ROLES = [
  { value: "ADMIN", label: "Club admin" },
  { value: "STAFF", label: "Staff" },
  { value: "MEMBER", label: "Member" },
] as const;

export const CLUB_PLANS = {
  STARTER: {
    name: "Club Starter",
    priceCents: 0,
    yearlyCents: 0,
    blurb: "For new clubs and casual get-togethers.",
    features: [
      "Up to 40 members",
      "1 active tournament at a time",
      "Unlimited club events",
      "Court directory and public club page",
    ],
  },
  PRO: {
    name: "Club Pro",
    priceCents: 4900,
    yearlyCents: 49000,
    blurb: "For working clubs that run play every week.",
    features: [
      "Unlimited members and staff",
      "Unlimited tournaments and leagues",
      "Brackets, scheduling and live scoring",
      "Waitlists, refunds and payment records",
    ],
  },
  ASSOCIATION: {
    name: "Association",
    priceCents: 14900,
    yearlyCents: 149000,
    blurb: "For multi-venue groups and district associations.",
    features: [
      "Everything in Club Pro",
      "Up to 10 clubs under one account",
      "Inter-club league tools",
      "Priority support and onboarding",
    ],
  },
} as const;

export type PlanKey = keyof typeof CLUB_PLANS;

export const PLAN_ORDER: PlanKey[] = ["STARTER", "PRO", "ASSOCIATION"];

export const US_STATES = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"],
  ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"],
  ["DC", "District of Columbia"], ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"],
  ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"],
  ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"],
  ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"],
  ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"],
  ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"], ["NM", "New Mexico"],
  ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"],
  ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"],
  ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"],
  ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"],
  ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
] as const;

export const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  REGISTRATION_CLOSED: "Registration closed",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  OPEN: "Open",
  CLOSED: "Closed",
  PENDING: "Pending payment",
  PENDING_PAYMENT: "Pending payment",
  CONFIRMED: "Confirmed",
  WAITLISTED: "Waitlisted",
  APPLIED: "Applied",
  DECLINED: "Declined",
  PAID: "Paid",
  REFUNDED: "Refunded",
  FAILED: "Failed",
  WAIVED: "Waived",
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  INVITED: "Invited",
  MAINTENANCE: "Maintenance",
  SCHEDULED: "Scheduled",
  WITHDRAWN: "Withdrawn",
  DISQUALIFIED: "Disqualified",
  STARTER: "Club Starter",
  PRO: "Club Pro",
  ASSOCIATION: "Association",
  PAST_DUE: "Past due",
  NEW: "New",
  READ: "Read",
  ADMIN: "Club admin",
  STAFF: "Staff",
  MEMBER: "Member",
  OWNER: "Owner",
  USER: "Player",
  PLATFORM_ADMIN: "Platform admin",
  MONTHLY: "Monthly",
  YEARLY: "Yearly",
  SINGLE_ELIMINATION: "Single elimination",
  DOUBLE_ELIMINATION: "Double elimination",
  ROUND_ROBIN: "Round robin",
  POOL_PLAY: "Pool play + playoffs",
  PLAYOFF: "Playoff",
  WINNERS: "Winners bracket",
  LOSERS: "Losers bracket",
  GRAND_FINAL: "Grand final",
  GRAND_FINAL_RESET: "Grand final reset",
  POOL: "Pool",
  FIXED_DOUBLES: "Fixed-partner doubles",
  INTER_CLUB: "Inter-club league",
  DOUBLES: "Doubles",
  MIXED: "Mixed doubles",
  SINGLES: "Singles",
  ANY: "Open to all",
  MENS: "Men",
  WOMENS: "Women",
  OPEN_PLAY: "Open play",
  SOCIAL: "Social",
  CLINIC: "Clinic",
  FUNDRAISER: "Fundraiser",
  OTHER: "Other",
  TOURNAMENT_REGISTRATION: "Tournament registration",
  LEAGUE_REGISTRATION: "League registration",
  LEAGUE_NIGHT: "League night sign-ups",
  CLUB_EVENT: "Club event",
  SUBSCRIPTION: "Club subscription",
};

export const VALID_TOURNAMENT_STATUSES = [
  "DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED",
] as const;

export const VALID_LEAGUE_STATUSES = [
  "DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED",
] as const;

export const FORMAT_LABEL = (v: string) => STATUS_LABELS[v] ?? v.replaceAll("_", " ").toLowerCase();
