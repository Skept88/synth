import { resolve4, resolve6 } from "node:dns/promises";

/** All addresses a name has right now. A name with only one address family is normal, so one lookup may fail. */
export async function lookupAddresses(hostname: string): Promise<string[]> {
  const answers = await Promise.allSettled([resolve4(hostname), resolve6(hostname)]);
  return answers.flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []));
}
