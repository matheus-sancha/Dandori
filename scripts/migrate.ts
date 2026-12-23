import { migrate } from "../db/migrate.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL to the database to migrate.");

const applied = await migrate(url);
console.log(applied.length ? `Applied ${applied.join(", ")}.` : "Nothing to apply.");
