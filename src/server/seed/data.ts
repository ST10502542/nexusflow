// Hand-written demo content. Pure data, no DB access (the sign-in action imports the demo constants from here).
// The demo credentials are deliberately PUBLIC test values shown on the login page: they are not secrets.
import type { Role } from "@/server/rbac";

export const DEMO_DOMAIN = "acme.test";
import { DEMO_SLUG } from "./constants";
export { DEMO_SLUG };
export const DEMO_PASSWORD = "demo1234";
export const DEMO_OWNER = `owner@${DEMO_DOMAIN}`;
/** The demo domain is reserved: signup and invites reject it, so only the seed can create (and reset) these accounts. */
export const isDemoDomain = (email: string) => email.trim().toLowerCase().endsWith(`@${DEMO_DOMAIN}`);

/** mulberry32: tiny seeded PRNG so every run produces the same demo. */
export function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Person = { key: string; name: string; email: string; role: Role; team: string; joinedDaysAgo: number };
const p = (key: string, name: string, role: Role, team: string, joinedDaysAgo: number, email = `${key}@${DEMO_DOMAIN}`): Person => ({
  key,
  name,
  email,
  role,
  team,
  joinedDaysAgo,
});

export const PEOPLE: Person[] = [
  p("olivia", "Olivia Park", "owner", "Operations", 400, DEMO_OWNER),
  p("adam", "Adam Reyes", "admin", "Operations", 380, `admin@${DEMO_DOMAIN}`),
  p("maya", "Maya Chen", "manager", "Development", 360, `manager@${DEMO_DOMAIN}`),
  p("leo", "Leo Martins", "member", "Development", 300, `member@${DEMO_DOMAIN}`),
  p("priya", "Priya Nair", "member", "Development", 290),
  p("tom", "Tom Okafor", "member", "Development", 240),
  p("sofia", "Sofia Alvarez", "member", "Development", 200),
  p("ben", "Ben Carter", "member", "Development", 120),
  p("hannah", "Hannah Lee", "manager", "Design", 330),
  p("diego", "Diego Ramos", "member", "Design", 250),
  p("zoe", "Zoe Bennett", "member", "Design", 160),
  p("ivy", "Ivy Walker", "manager", "Marketing", 310),
  p("noah", "Noah Kim", "member", "Marketing", 180),
  p("ethan", "Ethan Brooks", "manager", "Operations", 340),
  p("lena", "Lena Fischer", "member", "Operations", 90),
];
/** Exactly the seeded demo accounts (not the whole domain). */
const DEMO_EMAILS = new Set(PEOPLE.map((p) => p.email));
export const isDemoEmail = (email: string) => DEMO_EMAILS.has(email.trim().toLowerCase());
export const TEAMS = ["Development", "Design", "Marketing", "Operations"];

export type ProjectSeed = {
  name: string;
  description: string;
  team: string;
  lead: string;
  status: "planning" | "active" | "on_hold" | "completed";
  start: number;
  due: number; // day offsets from today
  customer?: number; // index into CUSTOMERS
  /** One char per task, open ones first then done: d done, b blocked, i in progress, t todo. `titles` follow the same order. */
  pattern: string;
  /** The first N open tasks get a past due date. */
  overdue: number;
  /** Assignees of open tasks, in order; open tasks beyond this list are unassigned. */
  open: string[];
  /** Assignees of done tasks, cycled. */
  done: string[];
  titles: string[];
};

export const PROJECTS: ProjectSeed[] = [
  {
    name: "Mobile App v2",
    description: "Second major release of the customer mobile app: offline mode, push notifications and a new onboarding flow.",
    team: "Development", lead: "maya", status: "active", start: -75, due: -12, customer: 0,
    pattern: "bbiiiitttdddddd", overdue: 4,
    open: ["maya", "priya", "maya", "leo", "maya", "tom", "maya", "maya"],
    done: ["leo", "priya", "maya", "tom", "sofia", "ben"],
    titles: [
      "Fix offline sync conflict on reconnect", "Resolve push token refresh failure on Android", "Optimize startup time on low-end devices",
      "Rebuild onboarding carousel", "Add biometric login", "Migrate analytics SDK", "Write release notes and store listing",
      "Accessibility audit for settings screens", "Set up beta distribution channel", "Design offline mode data model",
      "Implement push notification service", "Upgrade navigation library", "Add dark mode tokens", "Crash-free sessions dashboard",
      "Localize strings for Spanish",
    ],
  },
  {
    name: "Customer Portal Rebuild",
    description: "Replace the legacy customer portal with a faster, self-service experience.",
    team: "Development", lead: "priya", status: "active", start: -90, due: -4, customer: 1,
    pattern: "biitdddddd", overdue: 2,
    open: ["priya", "maya", "sofia"],
    done: ["priya", "ben", "sofia", "leo", "tom", "ben"],
    titles: [
      "Fix SSO redirect loop for enterprise tenants", "Build invoice history page", "Add role-based page visibility", "Write portal user guide",
      "Scaffold new portal shell", "Migrate login to the new auth service", "Ticket list with filters", "Profile and notification settings",
      "Load test the ticket API", "Cut over DNS for staging",
    ],
  },
  {
    name: "API Gateway Migration",
    description: "Move public APIs behind the new gateway with rate limiting and observability.",
    team: "Development", lead: "maya", status: "active", start: -40, due: 5, customer: 2,
    pattern: "iiiiitttt" + "ddd", overdue: 1,
    open: ["maya", "tom", "maya", "ben", "maya", "leo", "sofia", "tom", "priya"],
    done: ["tom", "maya", "ben"],
    titles: [
      "Route v2 endpoints through the gateway", "Configure per-key rate limits", "Add request tracing headers", "Port auth middleware",
      "Backfill gateway dashboards", "Write rollback runbook", "Contract tests for partner APIs", "Deprecation notice for v1 routes",
      "Security review of gateway config", "Inventory existing endpoints", "Choose gateway vendor", "Provision staging environment",
    ],
  },
  {
    name: "Data Warehouse",
    description: "Central warehouse for finance and product analytics, now in production.",
    team: "Development", lead: "tom", status: "completed", start: -120, due: -30, customer: 3,
    pattern: "dddddddd", overdue: 0, open: [],
    done: ["tom", "ben", "maya", "sofia", "tom", "leo"],
    titles: [
      "Model the finance schema", "Nightly ingestion jobs", "Row-level access policies", "Data quality checks", "Backfill two years of history",
      "Finance dashboards", "Document the data catalog", "Handover and training session",
    ],
  },
  {
    name: "Design System",
    description: "Shared component library and tokens so every product looks and feels the same.",
    team: "Design", lead: "hannah", status: "active", start: -60, due: -3, customer: 4,
    pattern: "iiittddddd", overdue: 2,
    open: ["hannah", "diego", "zoe", "diego", "zoe"],
    done: ["hannah", "diego", "zoe", "hannah", "diego"],
    titles: [
      "Finish form field components", "Document spacing and elevation tokens", "Build data table pattern", "Icon set cleanup",
      "Publish v1.0 to the package registry", "Audit existing buttons", "Color palette and contrast checks", "Typography scale",
      "Figma library structure", "Component naming guidelines",
    ],
  },
  {
    name: "Brand Refresh",
    description: "Updated logo, voice and visual identity. Paused until the budget review.",
    team: "Design", lead: "hannah", status: "on_hold", start: -45, due: 30, customer: 5,
    pattern: "tttttd", overdue: 0,
    open: ["zoe", "diego", "hannah", "zoe", "diego"],
    done: ["hannah"],
    titles: [
      "Logo exploration round 2", "Brand voice workshop", "Photography direction", "Stationery and slide templates", "Social avatar set",
      "Competitive brand review",
    ],
  },
  {
    name: "Q4 Campaign",
    description: "Year-end product campaign across email, social and paid channels.",
    team: "Marketing", lead: "ivy", status: "planning", start: 14, due: 60, customer: 6,
    pattern: "iittttttt" + "d", overdue: 0,
    open: ["ivy", "noah", "ivy", "noah", "ivy", "noah", "ivy", "noah", "ivy"],
    done: ["noah"],
    titles: [
      "Draft the email sequence", "Landing page copy", "Paid social creative brief", "Webinar outline", "Partner co-marketing outreach",
      "Budget and channel mix", "Influencer shortlist", "Tracking plan for UTM links", "Campaign retrospective template",
      "Define campaign goals and KPIs",
    ],
  },
  {
    name: "Office Move",
    description: "Relocate the team to the new downtown office with minimal downtime.",
    team: "Operations", lead: "ethan", status: "active", start: -20, due: 25,
    pattern: "iiitttdddd", overdue: 0,
    open: ["ethan", "lena", "ethan", "lena", "olivia", "ethan"],
    done: ["ethan", "lena", "adam", "ethan"],
    titles: [
      "Coordinate network and Wi-Fi install", "Order desks and monitors", "Plan the moving-day schedule", "Update address with vendors",
      "Badge access for all staff", "Safety inspection sign-off", "Sign the lease", "Floor plan approval", "Choose moving company",
      "Announce the move to the team",
    ],
  },
];

export const COMMENTS = [
  "Picked this up, will have an update by end of day.",
  "Blocked on the vendor reply, pinging them again.",
  "Looks good to me, moving it forward.",
  "Can we get a quick review on this before Friday?",
  "Pushed a fix to the branch, please take a look.",
  "Added the missing edge cases from the spec.",
  "This is bigger than we estimated, let's talk in standup.",
  "Customer asked about this again today.",
  "Done on my side, waiting on QA.",
  "Updated the description with the latest decisions.",
  "Thanks, that unblocks me.",
  "I'll pair with you on this tomorrow morning.",
  "Great progress, nice work everyone.",
  "Re-prioritizing this given the deadline.",
];

export const CUSTOMERS: { name: string; contact: string; note?: string }[] = [
  { name: "Northwind Logistics", contact: "Carla Dunn", note: "Annual contract, renews in spring." },
  { name: "Bluebird Health", contact: "Samir Patel" },
  { name: "Evergreen Foods", contact: "Marta Olsen" },
  { name: "Harbor & Finch Capital", contact: "James Whitfield", note: "Prefers quarterly business reviews." },
  { name: "Kestrel Aerospace", contact: "Ana Ibarra" },
  { name: "Lumen Education", contact: "Peter Hale" },
  { name: "Maple Street Bakery", contact: "Rosa Greene" },
  { name: "Orbit Fitness", contact: "Devon Clarke" },
  { name: "Pinecrest Realty", contact: "Nina Volkov" },
  { name: "Quartz Analytics", contact: "Omar Haddad" },
  { name: "Redwood Legal Group", contact: "Helen Brooks" },
  { name: "Summit Outdoor Co.", contact: "Tyler Nash" },
  { name: "Tidewater Marine", contact: "Beth Armstrong" },
  { name: "Union Square Media", contact: "Kofi Mensah" },
  { name: "Vertex Manufacturing", contact: "Liam Connor" },
  { name: "Willow Veterinary", contact: "Hana Sato" },
  { name: "Yarrow Interiors", contact: "Iris Delgado" },
  { name: "Zenith Credit Union", contact: "Marcus Bell" },
  { name: "Alder Software", contact: "Priscilla Wong" },
  { name: "Cobalt Energy", contact: "Victor Lang" },
];

export const DEAL_TITLES = [
  "Website redesign", "Annual support retainer", "Mobile app build", "Analytics dashboard", "Data migration", "Brand identity package",
  "Platform integration", "Security audit", "Training workshop series", "Customer portal", "Process automation", "Quarterly consulting",
];

export const ATTACHMENTS: { name: string; body: string }[] = [
  { name: "release-checklist.txt", body: "1. Freeze main\n2. Run regression suite\n3. Tag release\n4. Publish store listing\n" },
  { name: "bug-triage-notes.txt", body: "Top issues this week:\n- Offline sync conflicts\n- Push token refresh on Android\n" },
  { name: "gateway-endpoints.csv", body: "endpoint,owner,status\n/v2/orders,tom,migrated\n/v2/invoices,maya,in progress\n/v2/users,ben,todo\n" },
  { name: "design-tokens.csv", body: "token,value\nspace-1,4px\nspace-2,8px\nradius-md,8px\n" },
  { name: "move-day-schedule.txt", body: "07:00 Movers arrive\n09:00 IT cutover\n13:00 Furniture assembly\n16:00 Walkthrough\n" },
  { name: "campaign-budget.csv", body: "channel,budget\nEmail,4000\nPaid social,12000\nWebinar,3500\n" },
];
