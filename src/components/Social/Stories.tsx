// The stories row on Home and the full-screen story viewer.
import { t } from "../../i18n";
import { Glyph } from "./Glyph";
import { Face, useSocial } from "./context";
import type { StoryUpdate } from "../../types";

export type StoryGroup = { authorId: string; authorName: string; items: StoryUpdate[] };

export function groupStories(updates: StoryUpdate[], userId: string): StoryGroup[] {
  const groups = new Map<string, StoryUpdate[]>();
  // Oldest first inside a group, the order they were shared in.
  for (const update of [...updates].reverse()) {
    if (Date.parse(update.expiresAt) <= Date.now()) continue;
    groups.set(update.authorId, [...(groups.get(update.authorId) ?? []), update]);
  }
  const rank = (group: StoryGroup) => group.authorId === userId ? 0 : group.items.every((item) => item.viewed) ? 2 : 1;
  return [...groups.entries()].map(([authorId, items]) => ({ authorId, items, authorName: items[0].authorName }))
    .sort((first, second) => rank(first) - rank(second));
}

export function StoriesRow() {
  const { user, updates, people, followState, openStory, openCreate, openProfile } = useSocial();
  const groups = groupStories(updates, user.id);
  const mine = groups.find((group) => group.authorId === user.id);
  const others = groups.filter((group) => group.authorId !== user.id);
  const suggested = [...people.values()].filter((person) => person.status !== "connected" && followState(person.id) === "none" && !others.some((group) => group.authorId === person.id)).slice(0, 8);
  return <div className="so-stories" aria-label={t("Stories")}>
    <div className="so-story">
      <button type="button" className={`so-ring${mine ? "" : " is-empty"}`} aria-label={mine ? t("View your story") : t("Add to your story")} onClick={() => mine ? openStory(user.id) : openCreate("story")}><Face id={user.id} name={user.name} size={72} /></button>
      <button type="button" className="so-story-add" aria-label={t("Create a story")} onClick={() => openCreate("story")}><Glyph name="plus" size={14} /></button>
      <small>{t("Your story")}</small>
    </div>
    {others.map((group) => <div className="so-story" key={group.authorId}>
      <button type="button" className={`so-ring${group.items.every((item) => item.viewed) ? " is-seen" : group.items.some((item) => item.audience === "close") ? " is-close" : ""}`} aria-label={t("View {authorName}'s story", { authorName: group.authorName })} onClick={() => openStory(group.authorId)}><Face id={group.authorId} name={group.authorName} size={72} /></button>
      <small>{group.authorName}</small>
    </div>)}
    {suggested.map((person) => <div className="so-story" key={person.id}>
      <button type="button" className="so-ring is-empty" aria-label={t("Open {name}'s profile", { name: person.name })} onClick={() => openProfile(person.id)}><Face id={person.id} name={person.name} size={72} /><i className="so-story-suggest"><Glyph name="addUser" size={14} /></i></button>
      <small>{person.name}</small>
    </div>)}
  </div>;
}
