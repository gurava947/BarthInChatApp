/** Groups are out of INChat for now. INCHAT_GROUPS=1, for the build and for the server (groups.mjs), brings them back with
 *  everything that was in them. Saved Messages, which is kept like a group of one, is always there. */
export const groupsOn: boolean = import.meta.env.VITE_GROUPS === "1";
