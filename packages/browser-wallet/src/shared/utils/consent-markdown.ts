/**
 * Safe markdown for `consent:markdown:` messages.
 *
 * The message is parsed into a small tree and rendered as React elements (never as an HTML string), so raw HTML in
 * the message is shown as text. Only a subset is supported: headings, paragraphs, bold, italic, inline code, bullet
 * and numbered lists, quotes and rules. Links and images are not clickable or loaded: a link shows its text followed
 * by its address, an image its alt text, so the user always sees where a link points. Line breaks are kept so the
 * screen matches the signed message line for line.
 *
 * Ported from the Concordium ID App (`src/utils/consentMarkdown.ts`).
 */

export type MdInline =
    | { type: 'text'; text: string }
    | { type: 'break' }
    | { type: 'strong'; children: MdInline[] }
    | { type: 'em'; children: MdInline[] }
    | { type: 'code'; text: string };

export type MdBlock =
    | { type: 'heading'; level: 1 | 2 | 3; children: MdInline[] }
    | { type: 'paragraph'; children: MdInline[] }
    | { type: 'list'; ordered: boolean; items: MdInline[][] }
    | { type: 'quote'; children: MdInline[] }
    | { type: 'rule' };

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d{1,9}[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

function pushText(out: MdInline[], text: string) {
    if (!text) {
        return;
    }
    const last = out[out.length - 1];
    if (last?.type === 'text') {
        last.text += text;
    } else {
        out.push({ type: 'text', text });
    }
}

/** Index of the closing `marker` after `from`, or -1. */
function findClose(text: string, marker: string, from: number): number {
    const index = text.indexOf(marker, from);
    return index > from ? index : -1;
}

export function parseInline(text: string): MdInline[] {
    const out: MdInline[] = [];
    let i = 0;

    while (i < text.length) {
        const rest = text.slice(i);

        // Backslash escape: show the next character as is.
        if (rest[0] === '\\' && rest.length > 1) {
            pushText(out, rest[1]);
            i += 2;
            // eslint-disable-next-line no-continue
            continue;
        }

        if (rest[0] === '`') {
            const close = findClose(text, '`', i + 1);
            if (close !== -1) {
                out.push({ type: 'code', text: text.slice(i + 1, close) });
                i = close + 1;
                // eslint-disable-next-line no-continue
                continue;
            }
        }

        // Image: show the alt text only; nothing is loaded.
        const image = /^!\[([^\]]*)\]\(([^)\s]*)(?:\s[^)]*)?\)/.exec(rest);
        if (image) {
            pushText(out, image[1]);
            i += image[0].length;
            // eslint-disable-next-line no-continue
            continue;
        }

        // Link: show the text and the real address; nothing is clickable.
        const link = /^\[([^\]]+)\]\(([^)\s]*)(?:\s[^)]*)?\)/.exec(rest);
        if (link) {
            out.push(...parseInline(link[1]));
            if (link[2] && link[2] !== link[1]) {
                pushText(out, ` (${link[2]})`);
            }
            i += link[0].length;
            // eslint-disable-next-line no-continue
            continue;
        }

        let strongMarker: string | undefined;
        if (rest.startsWith('**')) {
            strongMarker = '**';
        } else if (rest.startsWith('__')) {
            strongMarker = '__';
        }
        if (strongMarker) {
            const close = findClose(text, strongMarker, i + 2);
            if (close !== -1) {
                out.push({ type: 'strong', children: parseInline(text.slice(i + 2, close)) });
                i = close + 2;
                // eslint-disable-next-line no-continue
                continue;
            }
        }

        if ((rest[0] === '*' || rest[0] === '_') && rest[1] && rest[1] !== ' ') {
            const close = findClose(text, rest[0], i + 1);
            if (close !== -1 && text[close - 1] !== ' ') {
                out.push({ type: 'em', children: parseInline(text.slice(i + 1, close)) });
                i = close + 1;
                // eslint-disable-next-line no-continue
                continue;
            }
        }

        pushText(out, rest[0]);
        i += 1;
    }

    return out;
}

/** Join lines into inline content, keeping each line break. */
function inlineLines(lines: string[]): MdInline[] {
    const out: MdInline[] = [];
    lines.forEach((line, index) => {
        if (index > 0) {
            out.push({ type: 'break' });
        }
        out.push(...parseInline(line));
    });
    return out;
}

const isParagraphLine = (line: string) =>
    Boolean(line.trim()) &&
    !HEADING.test(line) &&
    !BULLET.test(line) &&
    !NUMBERED.test(line) &&
    !QUOTE.test(line) &&
    !RULE.test(line);

export function parseConsentMarkdown(source: string): MdBlock[] {
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const blocks: MdBlock[] = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];
        const heading = HEADING.exec(line);
        let listPattern: RegExp | undefined;
        if (BULLET.test(line)) {
            listPattern = BULLET;
        } else if (NUMBERED.test(line)) {
            listPattern = NUMBERED;
        }

        if (!line.trim()) {
            i += 1;
        } else if (RULE.test(line)) {
            blocks.push({ type: 'rule' });
            i += 1;
        } else if (heading) {
            const level = Math.min(heading[1].length, 3) as 1 | 2 | 3;
            blocks.push({ type: 'heading', level, children: parseInline(heading[2]) });
            i += 1;
        } else if (listPattern) {
            const items: MdInline[][] = [];
            while (i < lines.length && listPattern.test(lines[i])) {
                items.push(parseInline((listPattern.exec(lines[i]) as RegExpExecArray)[1]));
                i += 1;
            }
            blocks.push({ type: 'list', ordered: listPattern === NUMBERED, items });
        } else if (QUOTE.test(line)) {
            const quoted: string[] = [];
            while (i < lines.length && QUOTE.test(lines[i])) {
                quoted.push((QUOTE.exec(lines[i]) as RegExpExecArray)[1]);
                i += 1;
            }
            blocks.push({ type: 'quote', children: inlineLines(quoted) });
        } else {
            const paragraph: string[] = [];
            while (i < lines.length && isParagraphLine(lines[i])) {
                paragraph.push(lines[i]);
                i += 1;
            }
            blocks.push({ type: 'paragraph', children: inlineLines(paragraph) });
        }
    }

    return blocks;
}
