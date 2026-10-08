import { db, runMigrations } from "@/server/db";

// Stub until SLICE-7 adds the demo workspace.
runMigrations(db);
console.log("no demo yet");
