import { createMiddleware } from "@tanstack/react-start";

async function resolveUserId(bearerToken?: string, guestTokens?: string) {
  const { assertSameSiteRequest } = await import("@/lib/auth/isolation.server");
  const { requireUserId, UnauthorizedError, DEV_USER_ID } = await import("@/lib/auth/verify.server");
  const { parseGuestTokens, resolveGuest } = await import("./guest.server");
  assertSameSiteRequest();
  let sessionId: string | null = null;
  try {
    sessionId = await requireUserId(bearerToken);
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) throw error;
  }
  const tokens = parseGuestTokens(guestTokens);
  if (sessionId && sessionId !== DEV_USER_ID) {
    await resolveGuest(tokens, sessionId);
    return sessionId;
  }
  const guestId = await resolveGuest(tokens, null);
  return guestId ?? sessionId;
}

export const optionalMember = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    const { getBearerToken } = await import("@/lib/auth/client");
    const { readGuestTokens } = await import("@/lib/pyramid/guest");
    return next({
      sendContext: {
        bearerToken: getBearerToken() ?? undefined,
        guestTokens: readGuestTokens().join(","),
      },
    });
  })
  .server(async ({ next, context }) => {
    const userId = await resolveUserId(context?.bearerToken, context?.guestTokens);
    return next({ context: { userId } });
  });

export const memberMiddleware = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    const { getBearerToken } = await import("@/lib/auth/client");
    const { readGuestTokens } = await import("@/lib/pyramid/guest");
    return next({
      sendContext: {
        bearerToken: getBearerToken() ?? undefined,
        guestTokens: readGuestTokens().join(","),
      },
    });
  })
  .server(async ({ next, context }) => {
    const { UnauthorizedError } = await import("@/lib/auth/verify.server");
    const userId = await resolveUserId(context?.bearerToken, context?.guestTokens);
    if (!userId) throw new UnauthorizedError();
    return next({ context: { userId } });
  });
