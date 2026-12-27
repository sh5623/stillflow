import { marked, type Token, type MarkedToken } from "marked";
import { Fragment, useMemo, type ReactNode } from "react";
import type { Entry } from "@/lib/api/generated/Entry";
import { pathOf, type Knowledge } from "./knowledge";

type Props = {
  entry: Entry;
  index: Knowledge;
  open: (entry: Entry) => void;
  text: string;
};

// Render a bounded set of Markdown tokens as React elements. No HTML injection,
// image loads, arbitrary file navigation, external links or document scripts.
export function Document({ entry, index, open, text }: Props) {
  const tokens = useMemo(() => {
    try {
      // A wiki alias inside a GFM table must not start another column.
      const markdown = text
        .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
        .replace(/^[ \t]*\|.*$/gm, (row) =>
          row.replace(/(\[\[[^\n\]|]+)(?<!\\)\|(?=[^\n\]]+\]\])/g, "$1\\|"),
        );
      return marked.lexer(markdown);
    } catch {
      return null;
    }
  }, [text]);

  function link(name: string, caption: string) {
    const target = index.resolve(entry, name);
    if (!target || target.id === entry.id) return <span className="kb-unresolved">{caption}</span>;
    return (
      <button type="button" className="kb-wiki" title={pathOf(target)} onClick={() => open(target)}>
        {caption}
      </button>
    );
  }
  function wiki(value: string) {
    return value.split(/(\[\[[^\]\n]+\]\])/g).map((part, i) => {
      if (i % 2 === 0) return part;
      const raw = part.slice(2, -2);
      const [name, alias] = raw.split("|");
      return <Fragment key={i}>{link(name!, alias || name!)}</Fragment>;
    });
  }
  function render(list: Token[], depth = 0): ReactNode {
    if (depth > 32) return list.map((t) => t.raw).join("");
    const inner = (tokens: Token[]) => render(tokens, depth + 1);
    return list.map((value, i) => {
      const t = value as MarkedToken;
      switch (t.type) {
        case "space":
        case "def":
          return null;
        case "heading": {
          if (i === 0 && t.depth === 1 && t.text === entry.title) return null;
          const H = t.depth <= 2 ? "h3" : t.depth === 3 ? "h4" : "h5";
          return <H key={i}>{inner(t.tokens)}</H>;
        }
        case "paragraph":
          return <p key={i}>{inner(t.tokens)}</p>;
        case "text":
          return <Fragment key={i}>{t.tokens ? inner(t.tokens) : wiki(t.text)}</Fragment>;
        case "strong":
          return <strong key={i}>{inner(t.tokens)}</strong>;
        case "em":
          return <em key={i}>{inner(t.tokens)}</em>;
        case "del":
          return <del key={i}>{inner(t.tokens)}</del>;
        case "hr":
          return <hr key={i} />;
        case "br":
          return <br key={i} />;
        case "escape":
          return t.text;
        case "blockquote":
          return <blockquote key={i}>{inner(t.tokens)}</blockquote>;
        case "code":
          return (
            <pre key={i}>
              <code>{t.text}</code>
            </pre>
          );
        case "codespan":
          return <code key={i}>{t.text}</code>;
        case "checkbox":
          return <span key={i}>{t.checked ? "☑ " : "☐ "}</span>;
        case "list": {
          const items = t.items.map((item, key) => <li key={key}>{inner(item.tokens)}</li>);
          return t.ordered ? (
            <ol key={i} start={Number(t.start) || 1}>
              {items}
            </ol>
          ) : (
            <ul key={i}>{items}</ul>
          );
        }
        case "table":
          return (
            <div className="kb-table" key={i}>
              <table>
                <thead>
                  <tr>
                    {t.header.map((cell, k) => (
                      <th key={k}>{inner(cell.tokens)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {t.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, k) => (
                        <td key={k}>{inner(cell.tokens)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        case "link":
          return (
            <Fragment key={i}>
              {/^[\w./가-힣-]+\.md(?:#.*)?$/i.test(t.href)
                ? link(t.href.replace(/^\.\//, ""), t.text)
                : t.raw}
            </Fragment>
          );
        default:
          return value.raw;
      }
    });
  }
  return <div className="kb-doc">{tokens ? render(tokens) : <pre>{text}</pre>}</div>;
}
