const buildNumber = value => /^\d+$/.test(String(value || '')) && Number.isSafeInteger(Number(value))
  ? Number(value) : 0;

const httpsUrl = value => {
  const text = String(value || '').trim();
  if (!text || text.length > 500) return null;
  try {
    return new URL(text).protocol === 'https:' ? text : null;
  } catch {
    return null;
  }
};

export function mobileUpdatePolicy(env = process.env) {
  return {
    android: {
      minimumBuild: buildNumber(env.MOBILE_ANDROID_MIN_BUILD),
      message: String(env.MOBILE_UPDATE_MESSAGE || 'Update Delivery Driver to continue.').slice(0, 500),
      updateUrl: httpsUrl(env.MOBILE_ANDROID_UPDATE_URL),
    },
  };
}
