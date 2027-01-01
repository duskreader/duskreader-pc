/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { Fragment, useMemo } from 'react';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { NoteInline } from '@/features/duskreader/updates/Updates.logic.ts';
import {
    createKeyMaker,
    inlinesText,
    noteBlockText,
    parseReleaseNotes,
} from '@/features/duskreader/updates/Updates.logic.ts';

const Inlines = ({ inlines }: { inlines: NoteInline[] }) => {
    const keyOf = createKeyMaker();
    return (
        <>
            {inlines.map((inline) => {
                const key = keyOf(`${inline.type}:${inline.text}`);
                switch (inline.type) {
                    case 'link':
                        return (
                            <Link key={key} href={inline.href} target="_blank" rel="noreferrer">
                                {inline.text}
                            </Link>
                        );
                    case 'code':
                        return (
                            <Box key={key} component="code" sx={{ fontFamily: 'monospace', fontSize: '0.9em' }}>
                                {inline.text}
                            </Box>
                        );
                    default:
                        return <Fragment key={key}>{inline.text}</Fragment>;
                }
            })}
        </>
    );
};

/**
 * A release's notes as plain blocks (headings, lists, paragraphs, https links). Nothing from the release is put into
 * the page as HTML. Long words and addresses wrap, so the notes fit a 390 px window.
 */
export const ReleaseNotes = ({ markdown, headingLevel = 4 }: { markdown: string; headingLevel?: 3 | 4 | 5 }) => {
    const blocks = useMemo(() => parseReleaseNotes(markdown), [markdown]);
    const headingComponent = `h${Math.min(headingLevel + 1, 6)}` as 'h4' | 'h5' | 'h6';
    const keyOfBlock = createKeyMaker();
    const keyOfItem = createKeyMaker();

    return (
        <Box sx={{ overflowWrap: 'anywhere', '& > :first-of-type': { mt: 0 } }}>
            {blocks.map((block) => {
                const key = keyOfBlock(`${block.type}:${noteBlockText(block)}`);
                if (block.type === 'heading') {
                    return (
                        <Typography
                            key={key}
                            variant="subtitle2"
                            component={headingComponent}
                            sx={{ mt: 1.5, mb: 0.5 }}
                        >
                            {block.text}
                        </Typography>
                    );
                }
                if (block.type === 'list') {
                    return (
                        <Box key={key} component="ul" sx={{ my: 0.5, pl: 3 }}>
                            {block.items.map((item) => (
                                <Typography key={keyOfItem(inlinesText(item))} component="li" variant="body2">
                                    <Inlines inlines={item} />
                                </Typography>
                            ))}
                        </Box>
                    );
                }
                return (
                    <Typography key={key} variant="body2" sx={{ my: 0.5 }}>
                        <Inlines inlines={block.inlines} />
                    </Typography>
                );
            })}
        </Box>
    );
};
