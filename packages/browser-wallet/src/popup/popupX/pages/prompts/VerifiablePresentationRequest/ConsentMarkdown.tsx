/* eslint-disable react/no-array-index-key */
import React, { ReactNode, useMemo } from 'react';
import { MdBlock, MdInline, parseConsentMarkdown } from '@shared/utils/consent-markdown';

// Built as React elements from a parsed tree, never as an HTML string, so raw HTML in the message is shown as text.
function renderInline(nodes: MdInline[]): ReactNode[] {
    return nodes.map((node, index) => {
        switch (node.type) {
            case 'text':
                return node.text;
            case 'break':
                return <br key={index} />;
            case 'strong':
                return <strong key={index}>{renderInline(node.children)}</strong>;
            case 'em':
                return <em key={index}>{renderInline(node.children)}</em>;
            case 'code':
                return <code key={index}>{node.text}</code>;
            default:
                return null;
        }
    });
}

function renderBlock(block: MdBlock, index: number): ReactNode {
    switch (block.type) {
        case 'heading': {
            const Heading = `h${block.level + 2}` as 'h3' | 'h4' | 'h5';
            return <Heading key={index}>{renderInline(block.children)}</Heading>;
        }
        case 'paragraph':
            return <p key={index}>{renderInline(block.children)}</p>;
        case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return (
                <List key={index}>
                    {block.items.map((item, itemIndex) => (
                        <li key={itemIndex}>{renderInline(item)}</li>
                    ))}
                </List>
            );
        }
        case 'quote':
            return <blockquote key={index}>{renderInline(block.children)}</blockquote>;
        case 'rule':
            return <hr key={index} />;
        default:
            return null;
    }
}

type Props = {
    source: string;
};

export default function ConsentMarkdown({ source }: Props) {
    const blocks = useMemo(() => parseConsentMarkdown(source), [source]);
    return <div className="verifiable-presentation-request__consent-markdown">{blocks.map(renderBlock)}</div>;
}
