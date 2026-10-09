import { db, runMigrations } from "@/server/db";
import { DEMO_DOMAIN, DEMO_SLUG } from "@/server/seed/data";
import { seedDemo } from "@/server/seed/demo";

runMigrations(db);
seedDemo({ name: "Acme Digital", slug: DEMO_SLUG, emailDomain: DEMO_DOMAIN }).then(
  () => console.log("Demo workspace 'Acme Digital' seeded. Sign in with owner@acme.test / demo1234 (or use Explore the demo)."),
  (e) => {
    console.error("Seeding failed:", e);
    process.exit(1);
  },
);
