import { getSql } from "@/lib/db";

const TOKEN = /^[a-f0-9]{64}$/;

export function parseGuestTokens(value: unknown) {
  return String(value ?? "")
    .split(",")
    .map((token) => token.trim())
    .filter((token) => TOKEN.test(token))
    .slice(0, 12);
}

/** Turns this device's guest passes into one user id. A later Google login takes the seats over. */
export async function resolveGuest(tokens: string[], sessionId: string | null): Promise<string | null> {
  if (!tokens.length) return sessionId;
  const sql = await getSql();
  const rows = await sql.query<{ user_id: string | null }>(
    `select distinct user_id from ladder_players where guest_token in (${tokens.map((_, index) => `$${index + 1}`).join(",")})`,
    tokens,
  );
  const ids = rows.map((row) => row.user_id).filter((id): id is string => Boolean(id));
  if (sessionId) {
    for (const id of ids) {
      if (!id.startsWith("guest:") || id === sessionId) continue;
      await sql`
        update ladder_players as guest
        set user_id = ${sessionId}
        where guest.user_id = ${id}
          and not exists (
            select 1 from ladder_players as taken
            where taken.ladder_id = guest.ladder_id and taken.user_id = ${sessionId} and taken.id <> guest.id
          )
      `;
    }
    return sessionId;
  }
  const guests = ids.filter((id) => id.startsWith("guest:"));
  const primary = guests[0];
  if (!primary) return null;
  for (const id of guests.slice(1)) {
    await sql`
      update ladder_players as guest
      set user_id = ${primary}
      where guest.user_id = ${id}
        and not exists (
          select 1 from ladder_players as taken
          where taken.ladder_id = guest.ladder_id and taken.user_id = ${primary} and taken.id <> guest.id
        )
    `;
  }
  return primary;
}
