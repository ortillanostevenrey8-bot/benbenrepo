
import { createClient } from "@supabase/supabase-js";
import { auth } from "../pages/firebase/firebase";

const supabaseUrl = process.env.REACT_APP_SUPABASE_URL?.trim()
  || "https://walastik-ai.supabase.co";
const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY?.trim();
const DOCUMENT_BUCKET = "walastik-documents";

let supabaseClient;

export function isWalastikSupabaseConfigured() {
  return Boolean(supabaseUrl && supabaseAnonKey);
}

function getSupabaseClient() {
  if (!isWalastikSupabaseConfigured()) {
    throw new Error(
      "Supabase is not configured. Set REACT_APP_SUPABASE_ANON_KEY in .env.local for local "
      + "development and in your GitHub-connected deployment environment, then rebuild the app."
    );
  }

  if (!supabaseClient) {
    supabaseClient = createClient(supabaseUrl, supabaseAnonKey);
  }

  return supabaseClient;
}

async function invokeSupabaseFunction(functionName, body, signInMessage) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error(signInMessage);
  }

  const client = getSupabaseClient();
  const token = await user.getIdToken();
  const { data, error } = await client.functions.invoke(functionName, {
    body,
    headers: { Authorization: `Bearer ${token}` },
  });

  if (error) {
    if (error.name === "FunctionsFetchError") {
      const endpoint = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/${functionName}`;
      throw new Error(
        `Failed to send a request to the Edge Function at ${endpoint}. Verify the Supabase project URL, confirm ${functionName} is deployed, and check network access.`
      );
    }

    let message = error.message || "The Supabase function request failed.";
    if (error.context instanceof Response) {
      try {
        const responseBody = await error.context.json();
        if (typeof responseBody?.error === "string") {
          message = responseBody.error;
        }
      } catch {
        // Keep the original Supabase error when its response is not JSON.
      }
    }
    throw new Error(message);
  }

  return data;
}

export async function callWalastikRag(action, payload = {}) {
  return invokeSupabaseFunction(
    "walastik-rag",
    { action, ...payload },
    "Sign in to use WALASTIK document search."
  );
}

export async function deleteFirebaseUserAccount(uid) {
  return invokeSupabaseFunction(
    "delete-user-account",
    { uid },
    "Sign in to delete user accounts."
  );
}

export async function uploadWalastikFile(path, token, file, contentType) {
  let lastError = null;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const uploadPromise = getSupabaseClient()
      .storage
      .from(DOCUMENT_BUCKET)
      .uploadToSignedUrl(path, token, file, { contentType });
    let timeoutId;
    const timeoutPromise = new Promise((resolve) => {
      timeoutId = setTimeout(() => resolve({
        error: new Error("The Supabase upload timed out. Check your connection and retry."),
      }), 60000);
    });
    const { error } = await Promise.race([uploadPromise, timeoutPromise])
      .finally(() => clearTimeout(timeoutId));
    if (!error) return;

    lastError = error;
    if (attempt === 1) {
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }

  const rawMessage = lastError?.message || "Supabase Storage rejected the upload.";
  if (/missing|insufficient|permission|row-level security/i.test(rawMessage)) {
    throw new Error(
      "Supabase Storage denied this upload. Confirm the walastik-documents bucket is deployed "
      + "and the frontend Supabase key is valid."
    );
  }
  if (/bucket.*not.*found|not found/i.test(rawMessage)) {
    throw new Error(
      "The walastik-documents Supabase bucket does not exist. Run the Supabase migration."
    );
  }
  if (/retry.*limit|retry-limit-exceeded|rate.*limit/i.test(rawMessage)) {
    throw new Error(
      "Supabase Storage rejected the upload due to a retry limit. Delete the failed item, "
      + "wait a few minutes, then upload it again."
    );
  }
  if (/storage.*limit|size.*limit|quota|exceeded/i.test(rawMessage)) {
    throw new Error(
      "Supabase Storage has reached a size or quota limit. Reduce the file size or free Storage "
      + "space, then retry."
    );
  }
  throw new Error(rawMessage);
}
