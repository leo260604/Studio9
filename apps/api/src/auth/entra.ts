import * as oidc from "openid-client";
import { env } from "../config/env.js";

/**
 * Microsoft Entra ID Single Sign-on (OpenID Connect, Authorization Code Flow mit PKCE).
 * Aktiv nur, wenn ENTRA_TENANT_ID, ENTRA_CLIENT_ID, ENTRA_CLIENT_SECRET und ENTRA_REDIRECT_URI gesetzt sind.
 */
export function isEntraConfigured() {
  return Boolean(env.ENTRA_TENANT_ID && env.ENTRA_CLIENT_ID && env.ENTRA_CLIENT_SECRET && env.ENTRA_REDIRECT_URI);
}

let configPromise: Promise<oidc.Configuration> | null = null;
function getConfig() {
  configPromise ??= oidc.discovery(
    new URL(`https://login.microsoftonline.com/${env.ENTRA_TENANT_ID}/v2.0`),
    env.ENTRA_CLIENT_ID!,
    env.ENTRA_CLIENT_SECRET!,
  );
  return configPromise;
}

export async function buildLoginUrl() {
  const config = await getConfig();
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: env.ENTRA_REDIRECT_URI!,
    scope: "openid profile email",
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state,
    nonce,
  });
  return { url: url.href, flow: { verifier, state, nonce } };
}

export async function handleCallback(currentUrl: URL, flow: { verifier: string; state: string; nonce: string }) {
  const config = await getConfig();
  const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
    pkceCodeVerifier: flow.verifier,
    expectedState: flow.state,
    expectedNonce: flow.nonce,
  });
  const claims = tokens.claims();
  if (!claims) throw new Error("Keine ID-Token-Claims erhalten.");
  const email = String(claims.email ?? claims.preferred_username ?? "").toLowerCase();
  return {
    externalId: String(claims.oid ?? claims.sub),
    email,
    name: String(claims.name ?? email),
    appRoles: Array.isArray(claims.roles) ? (claims.roles as string[]) : [],
  };
}

/** Übersetzt Entra-App-Rollen (z. B. "Studio9.Admin") in lokale Rollen. Ohne Zuordnung: Mitarbeiter. */
export function mapEntraRole(appRoles: string[]): string {
  const map = Object.fromEntries(
    (env.ENTRA_ROLE_MAP ?? "")
      .split(",")
      .map((p) => p.split("=").map((s) => s.trim()))
      .filter((p) => p.length === 2 && p[0] && p[1]),
  ) as Record<string, string>;
  const mapped = appRoles.map((r) => map[r]).filter(Boolean);
  if (mapped.includes("SYSTEM_ADMIN")) return "SYSTEM_ADMIN";
  if (mapped.includes("STUDIO_ADMIN")) return "STUDIO_ADMIN";
  return "EMPLOYEE";
}
