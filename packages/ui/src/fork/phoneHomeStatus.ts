import { create } from 'zustand';

type PageStatus = { text: string; attention: boolean };

export const usePhoneHomeStatusStore = create<{ status: PageStatus | null; barEvents: readonly string[] }>()(() => ({ status: null, barEvents: [] }));
