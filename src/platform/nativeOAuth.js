/**
 * Google sign-in for the iPad (Capacitor) app.
 *
 * The web flow redirects the whole page to Google and back to
 * `window.location.origin`. Inside the iPad app that origin is
 * `capacitor://localhost`, which Supabase does not accept, so Supabase fell
 * back to the Site URL and left the guest on app.studiophotuna.com instead of
 * the installed app.
 *
 * Here Google opens in an in-app Safari sheet (@capacitor/browser). Supabase
 * redirects to the app's own URL scheme, iOS hands that URL back to the app
 * (@capacitor/app `appUrlOpen`), and the session is stored from it.
 *
 * Requires:
 *   - CFBundleURLTypes with scheme `com.photuna.app` in ios/App/App/Info.plist
 *   - `com.photuna.app://auth-callback` in Supabase → Authentication →
 *     URL Configuration → Redirect URLs
 */
import { Capacitor } from '@capacitor/core';

export const NATIVE_AUTH_CALLBACK = 'com.photuna.app://auth-callback';

export function isNativeApp() {
  try {
    return Capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
}

function readCallbackParams(url) {
  const params = new URLSearchParams();
  const hashIndex = url.indexOf('#');
  const queryIndex = url.indexOf('?');
  if (queryIndex !== -1) {
    const end = hashIndex > queryIndex ? hashIndex : url.length;
    new URLSearchParams(url.slice(queryIndex + 1, end)).forEach((v, k) => params.set(k, v));
  }
  if (hashIndex !== -1) {
    new URLSearchParams(url.slice(hashIndex + 1)).forEach((v, k) => params.set(k, v));
  }
  return params;
}

async function completeFromCallback(supabase, url) {
  const params = readCallbackParams(url);
  const oauthError = params.get('error_description') || params.get('error');
  if (oauthError) throw new Error(oauthError.replace(/\+/g, ' '));

  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw error;
    return;
  }

  const code = params.get('code');
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return;
  }

  throw new Error('Google sign-in did not return a session. Please try again.');
}

/**
 * Resolves once the session is stored, or with `{ cancelled: true }` when the
 * operator closes the Google sheet. Rejects on a Google or Supabase error.
 */
export async function signInWithGoogleNative(supabase, queryParams) {
  const [{ App }, { Browser }] = await Promise.all([
    import('@capacitor/app'),
    import('@capacitor/browser'),
  ]);

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: NATIVE_AUTH_CALLBACK,
      skipBrowserRedirect: true,
      queryParams,
    },
  });
  if (error) throw error;
  if (!data?.url) throw new Error('Google sign-in could not start.');

  return new Promise((resolve, reject) => {
    let settled = false;
    let urlListener = null;
    let closeListener = null;
    let cancelTimer = null;

    const settle = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(cancelTimer);
      urlListener?.remove?.();
      closeListener?.remove?.();
      if (err) reject(err);
      else resolve(value);
    };

    (async () => {
      urlListener = await App.addListener('appUrlOpen', async ({ url }) => {
        if (typeof url !== 'string' || !url.startsWith(NATIVE_AUTH_CALLBACK)) return;
        clearTimeout(cancelTimer);
        Browser.close().catch(() => {});
        try {
          await completeFromCallback(supabase, url);
          settle(null, { cancelled: false });
        } catch (e) {
          settle(e);
        }
      });
      // The sheet also closes right after a successful redirect, and that
      // event can arrive before appUrlOpen. Wait briefly before treating a
      // close as the operator cancelling.
      closeListener = await Browser.addListener('browserFinished', () => {
        cancelTimer = setTimeout(() => settle(null, { cancelled: true }), 1500);
      });
      await Browser.open({ url: data.url, presentationStyle: 'popover' });
    })().catch((e) => settle(e));
  });
}
