/**
 * On-page "Check & Save" button and result panel.
 *
 * Rendered inside a Shadow DOM so the host site's CSS can never restyle it
 * (plan 6.5) and so our styles never leak into the site. All captured text is
 * written with textContent, never innerHTML.
 */

export type Tone = "info" | "ok" | "warn" | "danger";

export interface UiItem {
  text: string;
  /** Verbatim quote from the post, rendered as a blockquote. */
  quote?: string;
  tag?: string;
}

export interface UiSection {
  title: string;
  items: UiItem[];
}

export interface UiView {
  heading: string;
  tone: Tone;
  badge?: string;
  body?: string;
  sections?: UiSection[];
  link?: { label: string; href: string };
  busy?: boolean;
}

export interface ContentUi {
  /** Button the user clicks to capture + check the page. */
  checkButton: HTMLButtonElement;
  render(view: UiView): void;
  close(): void;
}

const STYLE = `
  :host { all: initial; }
  .wrap {
    position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    font-size: 14px; line-height: 1.45; color: #18181b;
  }
  button {
    font: inherit; cursor: pointer; border: 0; border-radius: 9999px;
    padding: 10px 16px; font-weight: 600;
    background: #0f766e; color: #fff; box-shadow: 0 4px 14px rgba(0,0,0,.25);
  }
  button:hover { background: #115e59; }
  button:disabled { opacity: .6; cursor: default; }
  .panel {
    width: min(380px, calc(100vw - 32px)); max-height: min(70vh, 560px);
    overflow-y: auto; margin-bottom: 10px; border-radius: 12px;
    background: #fff; box-shadow: 0 10px 40px rgba(0,0,0,.3);
    border: 1px solid #d4d4d8; padding: 14px;
  }
  .panel[hidden] { display: none; }
  .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .heading { font-weight: 700; font-size: 15px; }
  .close {
    flex: none; border: 0; background: transparent; color: #52525b;
    font-size: 18px; line-height: 1; padding: 0 2px; box-shadow: none;
  }
  .badge {
    display: inline-block; margin-top: 6px; border-radius: 9999px;
    padding: 2px 8px; font-size: 12px; font-weight: 600;
  }
  .t-info .badge { background: #e0f2fe; color: #075985; }
  .t-ok .badge { background: #d1fae5; color: #065f46; }
  .t-warn .badge { background: #fef3c7; color: #92400e; }
  .t-danger .badge { background: #fee2e2; color: #991b1b; }
  .body { margin-top: 8px; color: #3f3f46; }
  .section { margin-top: 12px; }
  .section h3 {
    margin: 0 0 6px; font-size: 12px; font-weight: 600; text-transform: uppercase;
    letter-spacing: .04em; color: #71717a;
  }
  .item { margin: 0 0 8px; }
  .tag { font-weight: 600; }
  blockquote {
    margin: 4px 0 0; padding: 2px 0 2px 10px; border-left: 3px solid #d4d4d8;
    color: #52525b; font-style: italic; overflow-wrap: anywhere;
  }
  a { color: #0f766e; font-weight: 600; }
  .busy { margin-top: 8px; color: #71717a; font-size: 13px; }
  .dots::after { content: "…"; animation: none; }
`;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  return el;
}

export function mountUi(onCheck: () => void): ContentUi {
  const host = document.createElement("div");
  host.id = "jobsafe-extension-root";
  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = STYLE;

  const wrap = element("div", "wrap");
  const panel = element("div", "panel");
  panel.hidden = true;
  const checkButton = element("button");
  checkButton.type = "button";
  checkButton.textContent = "Check & Save";
  checkButton.addEventListener("click", onCheck);
  wrap.append(panel, checkButton);
  shadow.append(style, wrap);
  document.documentElement.append(host);

  function render(view: UiView): void {
    panel.hidden = false;
    panel.className = `panel t-${view.tone}`;
    panel.replaceChildren();

    const head = element("div", "head");
    const heading = element("div", "heading");
    heading.textContent = view.heading;
    const close = element("button", "close");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", () => closePanel());
    head.append(heading, close);
    panel.append(head);

    if (view.badge) {
      const badge = element("span", "badge");
      badge.textContent = view.badge;
      panel.append(badge);
    }
    if (view.body) {
      const body = element("p", "body");
      body.textContent = view.body;
      panel.append(body);
    }
    for (const section of view.sections ?? []) {
      const box = element("div", "section");
      const title = element("h3");
      title.textContent = section.title;
      box.append(title);
      for (const item of section.items) {
        const row = element("div", "item");
        if (item.tag) {
          const tag = element("span", "tag");
          tag.textContent = `${item.tag}: `;
          row.append(tag);
        }
        row.append(item.text);
        if (item.quote) {
          const quote = element("blockquote");
          quote.textContent = `“${item.quote}”`;
          row.append(quote);
        }
        box.append(row);
      }
      panel.append(box);
    }
    if (view.link) {
      const link = element("a");
      link.href = view.link.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = view.link.label;
      const box = element("div", "section");
      box.append(link);
      panel.append(box);
    }
    if (view.busy) {
      const busy = element("div", "busy dots");
      busy.textContent = "Checking in the background";
      panel.append(busy);
    }
  }

  function closePanel(): void {
    panel.hidden = true;
  }

  return { checkButton, render, close: closePanel };
}
