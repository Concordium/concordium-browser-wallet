import { MdInline, parseConsentMarkdown, parseInline } from '../src/shared/utils/consent-markdown';

describe('parseConsentMarkdown', () => {
    it('parses headings, paragraphs, lists, quotes and rules', () => {
        const blocks = parseConsentMarkdown(
            '# Title\n\nFirst line\nsecond line\n\n- one\n- two\n\n1. a\n2. b\n\n> note\n\n---'
        );
        expect(blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'list', 'list', 'quote', 'rule']);
        expect(blocks[0]).toEqual({ type: 'heading', level: 1, children: [{ type: 'text', text: 'Title' }] });
        expect(blocks[1]).toEqual({
            type: 'paragraph',
            children: [{ type: 'text', text: 'First line' }, { type: 'break' }, { type: 'text', text: 'second line' }],
        });
        expect(blocks[2]).toMatchObject({
            type: 'list',
            ordered: false,
            items: [[{ text: 'one' }], [{ text: 'two' }]],
        });
        expect(blocks[3]).toMatchObject({ type: 'list', ordered: true });
    });

    it('caps headings at level 3', () => {
        expect(parseConsentMarkdown('###### Small')[0]).toMatchObject({ type: 'heading', level: 3 });
    });

    it('handles Windows line endings', () => {
        expect(parseConsentMarkdown('a\r\nb')[0]).toMatchObject({ type: 'paragraph' });
    });
});

describe('parseInline', () => {
    it('parses bold, italic and code', () => {
        expect(parseInline('**bold** and *it* and `x`')).toEqual([
            { type: 'strong', children: [{ type: 'text', text: 'bold' }] },
            { type: 'text', text: ' and ' },
            { type: 'em', children: [{ type: 'text', text: 'it' }] },
            { type: 'text', text: ' and ' },
            { type: 'code', text: 'x' },
        ]);
    });

    it('shows a link as its text and real address, never as a link', () => {
        expect(parseInline('[Pay here](https://evil.example)')).toEqual([
            { type: 'text', text: 'Pay here (https://evil.example)' },
        ]);
    });

    it('shows only the alt text of an image', () => {
        expect(parseInline('![logo](https://x.example/a.png)')).toEqual([{ type: 'text', text: 'logo' }]);
    });

    it('keeps raw HTML as plain text', () => {
        expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([
            { type: 'text', text: '<img src=x onerror=alert(1)>' },
        ]);
    });

    it('leaves unmatched markers and escapes as text', () => {
        expect(parseInline('2 * 3 = 6 and \\*not em\\*')).toEqual([{ type: 'text', text: '2 * 3 = 6 and *not em*' }]);
    });
});

const MAX_PARSE_MS = 50;

const timed = (run: () => unknown) => {
    const start = performance.now();
    run();
    return performance.now() - start;
};

const flatten = (nodes: MdInline[]): MdInline[] =>
    nodes.flatMap((n) => (n.type === 'strong' || n.type === 'em' ? [n, ...flatten(n.children)] : [n]));

const allText = (nodes: MdInline[]) =>
    flatten(nodes)
        .map((n) => (n.type === 'text' || n.type === 'code' ? n.text : ''))
        .join('');

describe('markdown conformance', () => {
    it('nests italic inside bold', () => {
        expect(parseInline('**a *b* c**')).toEqual([
            {
                type: 'strong',
                children: [
                    { type: 'text', text: 'a ' },
                    { type: 'em', children: [{ type: 'text', text: 'b' }] },
                    { type: 'text', text: ' c' },
                ],
            },
        ]);
    });

    it('shows bold inside italic without losing or inventing text', () => {
        expect(allText(parseInline('*a **b** c*'))).toBe('*a b c*');
    });

    it.each([
        ['**open', '**open'],
        ['*open', '*open'],
        ['_open', '_open'],
        ['__open', '__open'],
        ['`open', '`open'],
        ['[text](https://x.example', '[text](https://x.example'],
        ['**a *b**', 'a *b'],
    ])('keeps the text of unclosed marker %j visible', (source, visible) => {
        expect(allText(parseInline(source))).toBe(visible);
    });

    it('parses 1,000 pairs of ** quickly', () => {
        const source = '**'.repeat(2000);
        expect(timed(() => parseInline(source))).toBeLessThan(MAX_PARSE_MS);
    });

    it.each([
        ['unclosed bold and italic markers', '**a*'.repeat(500)],
        ['nested bold and italic', '*a **b** '.repeat(222)],
        ['unclosed links', '[a](b'.repeat(400)],
        ['unclosed images', '![a](b'.repeat(400)],
        ['backticks', '`a'.repeat(1000)],
        ['backslashes', '\\'.repeat(1000)],
    ])('parses a 2,000-character worst case of %s quickly', (_name, unit) => {
        const source = unit.slice(0, 2000);
        expect(timed(() => parseConsentMarkdown(source))).toBeLessThan(MAX_PARSE_MS);
    });

    it('does not render a javascript: link as a link or href', () => {
        const nodes = parseInline('[tap](javascript:alert(1))');
        expect(nodes.every((n) => n.type === 'text')).toBe(true);
        expect(JSON.stringify(nodes)).not.toMatch(/href|"link"/);
        expect(allText(nodes)).toBe('tap (javascript:alert(1))');
    });

    it('shows a bare URL as text', () => {
        expect(parseInline('see https://evil.example/x now')).toEqual([
            { type: 'text', text: 'see https://evil.example/x now' },
        ]);
    });

    it('shows a table as literal text', () => {
        expect(parseConsentMarkdown('| a | b |\n|---|---|\n| 1 | 2 |')).toEqual([
            {
                type: 'paragraph',
                children: [
                    { type: 'text', text: '| a | b |' },
                    { type: 'break' },
                    { type: 'text', text: '|---|---|' },
                    { type: 'break' },
                    { type: 'text', text: '| 1 | 2 |' },
                ],
            },
        ]);
    });

    it('shows raw HTML blocks as literal text', () => {
        const blocks = parseConsentMarkdown('<script>alert(1)</script>\n<a href="javascript:x">y</a>');
        expect(blocks).toHaveLength(1);
        expect(blocks[0].type).toBe('paragraph');
        expect(JSON.stringify(blocks)).toContain('<script>alert(1)</script>');
        expect(JSON.stringify(blocks)).toContain('<a href=');
    });
});
