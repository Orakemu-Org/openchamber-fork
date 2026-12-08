type AppInfo = { id?: unknown };

const nativeAppInfo = async (): Promise<AppInfo> => (await import('@capacitor/app')).App.getInfo();

export const readPushTopic = async (getInfo: () => Promise<AppInfo> = nativeAppInfo): Promise<string | null> => {
  try {
    const id = (await getInfo()).id;
    return typeof id === 'string' && id.trim() !== '' ? id.trim() : null;
  } catch {
    return null;
  }
};
