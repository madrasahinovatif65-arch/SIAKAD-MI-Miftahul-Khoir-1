import 'server-only';
import webpush from 'web-push';

export function getServerWebPush() {
  const {
    VAPID_SUBJECT: subject,
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
  } = process.env;

  if (!subject || !publicKey || !privateKey) return null;

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    return webpush;
  } catch {
    console.error('Konfigurasi VAPID server tidak valid.');
    return null;
  }
}
