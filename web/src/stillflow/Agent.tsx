import claude from "./assets/claude.svg?no-inline";
import codex from "./assets/codex.svg?no-inline";
import dots from "./assets/dots.jpg?no-inline";
import muse from "./assets/muse.jpg?no-inline";
import pickle from "./assets/pickle.jpg?no-inline";
import { known, type Assistant } from "./model";
const artwork: Record<Assistant, string> = {
  Claude: claude,
  Codex: codex,
  "Meta Muse": muse,
  "ChatGPT · dots": dots,
  Pickle: pickle,
};
export function Agent({ name }: { name: string }) {
  const key = known(name);
  return (
    <span className="sf-agent">
      {key && <img src={artwork[key]} alt="" width="19" height="19" />}
      {name}
    </span>
  );
}
