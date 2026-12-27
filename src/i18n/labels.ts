// INChat's own names for the ties between people. Only what the screen says: the server and the database keep their words.
// Before: Follow, Following, Followers, Unfollow, Follow requests.
import { t } from "./index";

export const labels = {
  get connect() { return t("Connect"); },
  get connected() { return t("Connected"); },
  get circle() { return t("Circle"); },
  get disconnect() { return t("Disconnect"); },
  get requested() { return t("Requested"); },
  get accept() { return t("Accept"); },
  get requests() { return t("Connection requests"); },
};
