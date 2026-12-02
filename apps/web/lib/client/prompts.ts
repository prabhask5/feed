// The prompt deck on the page (spec 13): the cards the owner has not retired, which one is
// drawn, and the words of the card a thought was written under.
import type { PromptRow, Settings } from "@feed/local";
import { journal } from "./journal";

const texts = new Map<string, string>();

/** The line for a thought written under a card. A card that is gone is still said to have been one. */
export const promptLine = (id: string) => texts.get(id) ?? "a card from the deck";

/** Reads the deck, so that the words of every card are in hand. */
export async function learnPrompts(): Promise<PromptRow[]> {
  const cards = await (await journal()).prompts();
  for (const card of cards) texts.set(card.id, card.text);
  return cards;
}

/** How often a card is shown, and the cards that may be: all but the retired ones. */
export async function deck(): Promise<{ mode: Settings["prompts"]; cards: PromptRow[] }> {
  const store = await journal();
  const [settings, cards] = [await store.settings(), await learnPrompts()];
  const retired = new Set(settings.retired_prompts);
  return { mode: settings.prompts, cards: cards.filter((card) => !retired.has(card.id)) };
}

/** A card from the deck, other than the one in hand when there is another. */
export function draw(
  cards: readonly PromptRow[],
  not?: string,
  random = Math.random,
): PromptRow | undefined {
  const others = cards.length > 1 ? cards.filter((card) => card.id !== not) : cards;
  return others[Math.floor(random() * others.length)];
}

/** "Sometimes" is one opening of the app in three. */
export const SOMETIMES = 1 / 3;
