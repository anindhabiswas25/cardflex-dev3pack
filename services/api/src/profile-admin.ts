// Takes a player name away for good (CF-115). Run where the database is:
//   CARDFLEX_PROFILES_DB=<file> node src/profile-admin.ts remove-name "<name>"
import { existsSync } from "node:fs";
import { Profiles } from "./profiles.ts";

const [cmd, name] = process.argv.slice(2), file = process.env.CARDFLEX_PROFILES_DB;
if (cmd !== "remove-name" || !name || !file || !existsSync(file)) {
  console.error('usage: CARDFLEX_PROFILES_DB=<existing file> profile-admin remove-name "<name>"');
  process.exit(1);
}
const wallet = new Profiles(file).removeName(name);
console.log(wallet ? `"${name}" was removed from ${wallet} and can't be used again` : `nobody has "${name}"; it can't be used from now on`);
