import type { Text } from "../languages/sv/editor";
import { english, type Message, type Value, type With } from "../languages/text";

/** Something the editor has words for in every language. */
export const msg = <S extends Text>(text: S, ...[values]: With<S, Value>): Message => (values ? { text, values } : { text });

/**
 * Something was refused, said so that whoever asked can do something about it.
 * Agents get it in English. The editor puts a `msg` in its own language, so what
 * someone can run into there is one; what only an agent can is a plain text.
 */
export class Told extends Error {
  readonly said: Message;
  constructor(said: string | Message) {
    super(typeof said === "string" ? said : english(said));
    this.said = typeof said === "string" ? { text: said } : said;
  }
}
