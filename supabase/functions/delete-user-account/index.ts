import {
  createRemoteJWKSet,
  jwtVerify,
} from "jose";

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);
const GOOGLE_CLOUD_SCOPE = "https://www.googleapis.com/auth/cloud-platform";
const GOOGLE_STS_URL = "https://sts.googleapis.com/v1/token";
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface GoogleWorkloadIdentityConfig {
  audience: string;
  serviceAccountEmail: string;
}

interface FirebaseCaller {
  uid: string;
  idToken: string;
}

interface FirestoreDocument {
  name: string;
  fields?: Record<string, Record<string, unknown>>;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

function getFirebaseProjectId(): string {
  const projectId = Deno.env.get("FIREBASE_PROJECT_ID");
  if (!projectId) {
    throw new HttpError(500, "The Firebase project ID is not configured in Supabase.");
  }
  return projectId;
}

function getWorkloadIdentityConfig(): GoogleWorkloadIdentityConfig {
  const audience = Deno.env.get("GOOGLE_WIF_AUDIENCE");
  const serviceAccountEmail = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_EMAIL");
  if (!audience || !serviceAccountEmail) {
    throw new HttpError(500, "Google Workload Identity is not configured in Supabase.");
  }
  return {
    audience,
    serviceAccountEmail,
  };
}

async function authenticate(request: Request, projectId: string): Promise<FirebaseCaller> {
  const authorization = request.headers.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new HttpError(401, "Sign in to delete user accounts.");
  }

  try {
    const { payload } = await jwtVerify(match[1], FIREBASE_JWKS, {
      audience: projectId,
      issuer: `https://securetoken.google.com/${projectId}`,
    });
    if (typeof payload.sub !== "string" || !payload.sub) {
      throw new Error("The Firebase token has no user ID.");
    }
    return { uid: payload.sub, idToken: match[1] };
  } catch {
    throw new HttpError(401, "Your sign-in has expired. Sign in again and retry.");
  }
}

async function getGoogleAccessToken(
  config: GoogleWorkloadIdentityConfig,
  firebaseIdToken: string
): Promise<string> {
  const federationResponse = await fetch(GOOGLE_STS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      audience: config.audience,
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
      scope: GOOGLE_CLOUD_SCOPE,
      subject_token: firebaseIdToken,
      subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    }),
  });
  if (!federationResponse.ok) {
    console.error("Google Workload Identity token exchange failed.", {
      status: federationResponse.status,
    });
    throw new HttpError(503, "Unable to authenticate with Google Workload Identity.");
  }

  const federationToken = await federationResponse.json() as { access_token?: unknown };
  if (typeof federationToken.access_token !== "string") {
    throw new HttpError(503, "Google Workload Identity did not return an access token.");
  }

  const serviceAccountUrl = new URL(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(config.serviceAccountEmail)}:generateAccessToken`
  );
  const impersonationResponse = await fetch(serviceAccountUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${federationToken.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      scope: [GOOGLE_CLOUD_SCOPE],
      lifetime: "3600s",
    }),
  });
  if (!impersonationResponse.ok) {
    console.error("Google service-account impersonation failed.", {
      status: impersonationResponse.status,
    });
    throw new HttpError(503, "Unable to impersonate the Firebase admin service account.");
  }

  const impersonationToken = await impersonationResponse.json() as { accessToken?: unknown };
  if (typeof impersonationToken.accessToken !== "string") {
    throw new HttpError(503, "Google IAM Credentials did not return an access token.");
  }
  return impersonationToken.accessToken;
}

function firestoreDocumentsUrl(projectId: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
}

function getStringField(document: FirestoreDocument | null, field: string): string {
  const value = document?.fields?.[field]?.stringValue;
  return typeof value === "string" ? value : "";
}

async function readFirestoreDocument(
  documentsUrl: string,
  accessToken: string,
  path: string
): Promise<FirestoreDocument | null> {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${documentsUrl}/${encodedPath}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    console.error("Firebase profile lookup failed.", { status: response.status });
    throw new HttpError(503, "Unable to verify Firebase user profiles.");
  }
  return await response.json() as FirestoreDocument;
}

async function getUserProfiles(
  documentsUrl: string,
  accessToken: string,
  targetUid: string
): Promise<FirestoreDocument[]> {
  const [profileByUid, queryResponse] = await Promise.all([
    readFirestoreDocument(documentsUrl, accessToken, `users/${targetUid}`),
    fetch(`${documentsUrl}:runQuery`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "users" }],
          where: {
            fieldFilter: {
              field: { fieldPath: "uid" },
              op: "EQUAL",
              value: { stringValue: targetUid },
            },
          },
          limit: 500,
        },
      }),
    }),
  ]);
  if (!queryResponse.ok) {
    console.error("Firebase user profile query failed.", { status: queryResponse.status });
    throw new HttpError(503, "Unable to find Firebase user profiles.");
  }

  const queryRows = await queryResponse.json() as Array<{ document?: FirestoreDocument }>;
  if (queryRows.length >= 500) {
    throw new HttpError(409, "Too many user profiles are linked to this account to delete safely.");
  }

  const profiles = new Map<string, FirestoreDocument>();
  for (const row of queryRows) {
    if (row.document) profiles.set(row.document.name, row.document);
  }
  if (profileByUid) profiles.set(profileByUid.name, profileByUid);
  return [...profiles.values()];
}

async function getGoogleErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();
    return typeof body?.error?.message === "string" ? body.error.message : "";
  } catch {
    return "";
  }
}

async function deleteFirebaseAuthUser(
  projectId: string,
  accessToken: string,
  targetUid: string
): Promise<void> {
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:delete`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ localId: targetUid }),
    }
  );
  if (response.ok) return;

  const errorMessage = await getGoogleErrorMessage(response);
  if (response.status === 404 || /USER_NOT_FOUND/i.test(errorMessage)) return;
  console.error("Firebase Authentication account deletion failed.", { status: response.status });
  if (response.status === 403) {
    throw new HttpError(503, "The Firebase service account lacks permission to delete Authentication users.");
  }
  throw new HttpError(503, "Unable to delete the Firebase Authentication account.");
}

async function deleteFirestoreDocument(
  accessToken: string,
  documentName: string
): Promise<void> {
  const response = await fetch(`https://firestore.googleapis.com/v1/${documentName}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (response.ok || response.status === 404) return;
  console.error("Firebase profile cleanup failed.", { status: response.status });
  throw new HttpError(503, "Unable to remove a Firebase profile document.");
}

async function cleanupUserProfile(
  documentsUrl: string,
  accessToken: string,
  targetUid: string,
  profiles: FirestoreDocument[]
): Promise<void> {
  for (const profile of profiles) {
    const username = getStringField(profile, "username").trim().toLowerCase();
    if (/^[a-z0-9._-]{3,24}$/.test(username)) {
      const usernameDocument = await readFirestoreDocument(
        documentsUrl,
        accessToken,
        `usernameIndex/${username}`
      );
      if (usernameDocument && getStringField(usernameDocument, "uid") === targetUid) {
        await deleteFirestoreDocument(accessToken, usernameDocument.name);
      }
    }
  }

  for (const profile of profiles) {
    await deleteFirestoreDocument(accessToken, profile.name);
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Use POST to delete user accounts." }, 405);
  }

  try {
    const projectId = getFirebaseProjectId();
    const caller = await authenticate(request, projectId);
    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      throw new HttpError(400, "The request body must be valid JSON.");
    }
    if (
      typeof parsedBody !== "object"
      || parsedBody === null
      || Array.isArray(parsedBody)
    ) {
      throw new HttpError(400, "The request body must be a JSON object.");
    }

    const targetUid = (parsedBody as Record<string, unknown>).uid;
    if (
      typeof targetUid !== "string"
      || targetUid.trim() !== targetUid
      || targetUid.length < 1
      || targetUid.length > 128
      || targetUid.includes("/")
    ) {
      throw new HttpError(400, "A valid user account ID is required.");
    }
    if (targetUid === caller.uid) {
      throw new HttpError(409, "You cannot delete your own account from this panel.");
    }

    const accessToken = await getGoogleAccessToken(
      getWorkloadIdentityConfig(),
      caller.idToken
    );
    const documentsUrl = firestoreDocumentsUrl(projectId);
    const adminProfile = await readFirestoreDocument(
      documentsUrl,
      accessToken,
      `users/${caller.uid}`
    );
    if (getStringField(adminProfile, "role") !== "admin") {
      throw new HttpError(403, "Only administrators can delete user accounts.");
    }

    const profiles = await getUserProfiles(
      documentsUrl,
      accessToken,
      targetUid
    );
    if (profiles.length === 0) {
      throw new HttpError(404, "The user profile could not be found.");
    }
    if (profiles.some((profile) => getStringField(profile, "role") === "admin")) {
      throw new HttpError(409, "Administrator accounts must be demoted before they can be deleted.");
    }

    await deleteFirebaseAuthUser(projectId, accessToken, targetUid);
    try {
      await cleanupUserProfile(
        documentsUrl,
        accessToken,
        targetUid,
        profiles
      );
    } catch (error) {
      console.error("Firebase Authentication account was deleted, but profile cleanup failed.", {
        message: error instanceof Error ? error.message : "Unknown cleanup error",
      });
      throw new HttpError(
        500,
        "The sign-in account was deleted, but some profile data could not be cleaned up. Retry deletion to finish cleanup."
      );
    }

    return jsonResponse({ uid: targetUid, deleted: true });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof Error
      ? error.message
      : "Unexpected account deletion error.";
    if (!(error instanceof HttpError)) {
      console.error("Supabase account deletion function failed.", { message });
    }
    return jsonResponse({ error: message }, status);
  }
});
