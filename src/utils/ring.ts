/** What a person chose with the sound button of one incoming call. */
export type RingChoice = { id: string; on: boolean } | null;
/** Whether this call rings: as chosen for it, or else as the setting says. */
export const ringsNow = (choice: RingChoice, callId: string, setting: boolean) => choice?.id === callId ? choice.on : setting;
