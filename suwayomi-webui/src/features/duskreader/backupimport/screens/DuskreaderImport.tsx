/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CircularProgress from '@mui/material/CircularProgress';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import type { AlertColor } from '@mui/material/Alert';
import { useId, useRef, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { useAppTitle } from '@/features/navigation-bar/hooks/useAppTitle.ts';
import { LoadingPlaceholder } from '@/base/components/feedback/LoadingPlaceholder.tsx';
import { EmptyViewAbsoluteCentered } from '@/base/components/feedback/EmptyViewAbsoluteCentered.tsx';
import { defaultPromiseErrorHandler } from '@/lib/DefaultPromiseErrorHandler.ts';
import { getErrorMessage } from '@/lib/HelperFunctions.ts';
import { BackupImportRequests, useImagesFolder } from '@/features/duskreader/backupimport/BackupImport.requests.ts';
import {
    getImagesFolderProblem,
    getImportOutcome,
    getImportRows,
    isBackupFileName,
    isSameFolder,
    needsAttention,
    takeNames,
} from '@/features/duskreader/backupimport/BackupImport.logic.ts';
import type { ImportPartKey, ImportRowKind } from '@/features/duskreader/backupimport/BackupImport.logic.ts';
import type {
    DuskreaderImagesFolder,
    DuskreaderImportResult,
    SetImagesFolderResult,
} from '@/features/duskreader/backupimport/BackupImport.types.ts';

const MAX_LISTED_NAMES = 20;

// a path, the same in every language
const EXAMPLE_FOLDER = 'D:\\Duskreader\\images';

const useFolderResultMessage = (result: SetImagesFolderResult): { severity: AlertColor; text: string } => {
    const { t } = useLingui();

    switch (result) {
        case 'DONE':
            return { severity: 'success', text: t`This folder is used now.` };
        case 'RESET':
            return { severity: 'success', text: t`The default folder is used again.` };
        case 'NOT_ABSOLUTE':
            return {
                severity: 'error',
                text: t`Enter the whole path, starting with a drive letter such as D: on Windows, or with / on macOS and Linux.`,
            };
        case 'NOT_FOUND':
            return { severity: 'error', text: t`There is no such folder on the server's computer. Create it first.` };
        case 'NOT_A_FOLDER':
            return { severity: 'error', text: t`This is a file, not a folder.` };
        case 'NOT_READABLE':
            return { severity: 'error', text: t`The server isn't allowed to read this folder.` };
        default:
            return { severity: 'info', text: result };
    }
};

const FolderResultMessage = ({ result }: { result: SetImagesFolderResult }) => {
    const { severity, text } = useFolderResultMessage(result);

    return (
        <Alert severity={severity} role="status">
            {text}
        </Alert>
    );
};

const ImagesFolderSection = ({ folder }: { folder: DuskreaderImagesFolder }) => {
    const { t } = useLingui();
    const headingId = useId();
    const helpId = useId();

    const [path, setPath] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [lastResult, setLastResult] = useState<SetImagesFolderResult | null>(null);
    const [error, setError] = useState<string | null>(null);

    const problem = getImagesFolderProblem(path);
    const isUnchanged = path.trim() === '' || isSameFolder(path, folder.path);

    const save = async (newPath: string) => {
        setIsSaving(true);
        setLastResult(null);
        setError(null);
        try {
            const { result } = await BackupImportRequests.setImagesFolder(newPath);
            setLastResult(result);
            if (result === 'DONE' || result === 'RESET') {
                setPath('');
            }
        } catch (e) {
            setError(getErrorMessage(e));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1.5 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Images folder`}
            </Typography>
            <Typography id={helpId} variant="body2" sx={{ color: 'text.secondary' }}>
                {t`Saved images aren't inside the backup. Copy the "images" folder from the Android app's storage location to the computer Duskreader PC runs on, and enter its path here. It is a folder on the server's computer, not on the phone or computer you are browsing from. Images are used from there as they are, and new images you add are saved there too.`}
            </Typography>
            <Stack sx={{ gap: 0.5 }}>
                <Typography variant="body2" component="p">
                    {t`In use:`}{' '}
                    <Box component="code" sx={{ wordBreak: 'break-all', fontFamily: 'monospace' }}>
                        {folder.path}
                    </Box>
                </Typography>
                <Stack sx={{ flexDirection: 'row', gap: 1, flexWrap: 'wrap' }}>
                    {folder.isDefault && <Chip size="small" label={t`Default folder`} />}
                    {!folder.exists && folder.isDefault && (
                        <Chip size="small" variant="outlined" label={t`Created with the first image`} />
                    )}
                </Stack>
                {!folder.exists && !folder.isDefault && (
                    <Alert severity="warning">{t`This folder can't be found on the server's computer any more.`}</Alert>
                )}
                {folder.exists && !folder.isWritable && (
                    <Alert severity="warning">
                        {t`The server can read this folder but not save new images in it. Adding images will fail.`}
                    </Alert>
                )}
            </Stack>
            {!folder.canChange && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`Only someone who may change the server settings can choose the folder.`}
                </Typography>
            )}
            {folder.canChange && (
                <Stack
                    component="form"
                    autoComplete="off"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!problem && !isUnchanged) {
                            save(path);
                        }
                    }}
                    sx={{ gap: 1 }}
                >
                    <TextField
                        label={t`Folder on the server's computer`}
                        value={path}
                        onChange={(e) => setPath(e.target.value)}
                        placeholder={EXAMPLE_FOLDER}
                        error={!!problem}
                        helperText={
                            problem
                                ? t`Enter the whole path, starting with a drive letter such as D: on Windows, or with / on macOS and Linux.`
                                : t`The folder has to exist already.`
                        }
                        fullWidth
                        size="small"
                        slotProps={{
                            htmlInput: {
                                spellCheck: false,
                                autoCapitalize: 'off',
                                autoCorrect: 'off',
                                'aria-describedby': helpId,
                            },
                        }}
                    />
                    <Stack sx={{ flexDirection: 'row', gap: 1, flexWrap: 'wrap' }}>
                        <Button
                            type="submit"
                            variant="contained"
                            startIcon={<FolderOpenIcon />}
                            disabled={isSaving || !!problem || isUnchanged}
                        >
                            {t`Use this folder`}
                        </Button>
                        <Button variant="outlined" disabled={isSaving || folder.isDefault} onClick={() => save('')}>
                            {t`Use the default folder`}
                        </Button>
                    </Stack>
                    {lastResult && <FolderResultMessage result={lastResult} />}
                    {error && (
                        <Alert severity="error" role="status">
                            {t`The folder couldn't be changed: ${error}`}
                        </Alert>
                    )}
                </Stack>
            )}
        </Stack>
    );
};

const usePartText = () => {
    const { t } = useLingui();

    return (key: ImportPartKey, count: number): string => {
        switch (key) {
            case 'added':
                return t`${count} added`;
            case 'alreadyThere':
                return t`${count} already there`;
            case 'found':
                return t`${count} found on this server`;
            case 'notFound':
                return t`${count} not on this server`;
            case 'skipped':
                return t`${count} not imported`;
            case 'kept':
                return t`${count} kept as they were`;
            case 'missing':
                return t`${count} missing from the images folder`;
            case 'refused':
                return t`${count} refused`;
            default:
                return `${count}`;
        }
    };
};

const useRowLabel = () => {
    const { t } = useLingui();

    return (kind: ImportRowKind): string => {
        switch (kind) {
            case 'series':
                return t`Series with saved data`;
            case 'bookmarkTypes':
                return t`Bookmark types`;
            case 'bookmarks':
                return t`Bookmarks`;
            case 'notes':
                return t`Chapter notes`;
            case 'images':
                return t`Images`;
            case 'collections':
                return t`Collections`;
            case 'collectionItems':
                return t`Items in collections`;
            case 'seriesMatches':
                return t`PornhwaDB matches`;
            default:
                return kind;
        }
    };
};

const NameList = ({ label, names, total }: { label: string; names: string[]; total: number }) => {
    const { t } = useLingui();
    const headingId = useId();
    const { shown, more } = takeNames(names, MAX_LISTED_NAMES, total);

    if (!shown.length) {
        return null;
    }

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 0.5 }}>
            <Typography id={headingId} variant="subtitle2" component="h3">
                {label}
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 3 }}>
                {shown.map((name) => (
                    <Typography key={name} component="li" variant="body2" sx={{ wordBreak: 'break-all' }}>
                        {name}
                    </Typography>
                ))}
            </Box>
            {more > 0 && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {t`and ${more} more`}
                </Typography>
            )}
        </Stack>
    );
};

const ImportResultSection = ({ result }: { result: DuskreaderImportResult }) => {
    const { t } = useLingui();
    const headingId = useId();
    const partText = usePartText();
    const rowLabel = useRowLabel();

    const rows = getImportRows(result);
    const outcome = getImportOutcome(result);
    const summary = (() => {
        switch (outcome) {
            case 'empty':
                return {
                    severity: 'info' as const,
                    text: t`This backup has nothing from Duskreader to import. Was it made in Duskreader for Android, with chapters included?`,
                };
            case 'nothingNew':
                return { severity: 'success' as const, text: t`Everything in this backup was here already.` };
            default:
                return {
                    severity: needsAttention(result) ? ('warning' as const) : ('success' as const),
                    text: needsAttention(result)
                        ? t`Imported, but some things were left out. See below.`
                        : t`Imported. Importing the same backup again adds only what is new.`,
                };
        }
    })();

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Result`}
            </Typography>
            <Alert severity={summary.severity} role="status">
                {summary.text}
            </Alert>
            {result.libraryRestore === 'FAILED' && (
                <Alert severity="warning">
                    {t`Suwayomi's restore of the library didn't finish, so series that weren't on this server yet were left out. The server log says why.`}
                </Alert>
            )}
            {rows.length > 0 && (
                <List dense disablePadding aria-label={t`What was imported`}>
                    {rows.map((row) => (
                        <ListItem key={row.kind} disableGutters>
                            <ListItemText
                                primary={rowLabel(row.kind)}
                                secondary={row.parts.map((part) => partText(part.key, part.count)).join(' · ')}
                            />
                        </ListItem>
                    ))}
                </List>
            )}
            <NameList
                label={t`Series not on this server (add them to the library, or tick the restore option, and import again)`}
                names={result.skippedTitles}
                total={result.entriesSkipped}
            />
            <NameList
                label={t`Images not found in the images folder (copy them in and import again)`}
                names={result.missingImageNames}
                total={result.imagesMissing}
            />
        </Stack>
    );
};

const BackupFileSection = ({ onImported }: { onImported: (result: DuskreaderImportResult) => void }) => {
    const { t } = useLingui();
    const headingId = useId();
    const inputRef = useRef<HTMLInputElement>(null);

    const [file, setFile] = useState<File | null>(null);
    const [restoreLibraryFirst, setRestoreLibraryFirst] = useState(true);
    const [isImporting, setIsImporting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const isValidName = !file || isBackupFileName(file.name);

    const runImport = async () => {
        if (!file || !isValidName) {
            return;
        }
        setIsImporting(true);
        setError(null);
        try {
            onImported(await BackupImportRequests.importBackup(file, restoreLibraryFirst));
        } catch (e) {
            setError(getErrorMessage(e));
        } finally {
            setIsImporting(false);
        }
    };

    return (
        <Stack component="section" aria-labelledby={headingId} sx={{ gap: 1.5 }}>
            <Typography id={headingId} variant="h6" component="h2">
                {t`Backup file`}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t`Create a backup in Duskreader for Android with chapters included, and copy the .tachibk file to the computer you are using now.`}
            </Typography>
            <input
                ref={inputRef}
                type="file"
                accept=".tachibk,.gz"
                hidden
                data-testid="duskreader-backup-input"
                onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    setError(null);
                }}
            />
            <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
                <Button variant="outlined" startIcon={<UploadFileIcon />} onClick={() => inputRef.current?.click()}>
                    {t`Choose backup file…`}
                </Button>
                <Typography variant="body2" sx={{ wordBreak: 'break-all', minWidth: 0 }} aria-live="polite">
                    {file ? file.name : t`No file chosen`}
                </Typography>
            </Stack>
            {!isValidName && (
                <Alert severity="error" role="status">
                    {t`This isn't a backup file. Choose a file ending in .tachibk or .proto.gz.`}
                </Alert>
            )}
            <FormControlLabel
                control={
                    <Checkbox
                        checked={restoreLibraryFirst}
                        onChange={(e) => setRestoreLibraryFirst(e.target.checked)}
                    />
                }
                label={
                    <Stack>
                        <Typography variant="body2">{t`Also add series that aren't on this server yet`}</Typography>
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {t`Runs Suwayomi's restore of the same file first, as Settings → Backup → Restore backup does: library, categories, chapters, reading history and tracking.`}
                        </Typography>
                    </Stack>
                }
                sx={{ alignItems: 'flex-start', '& .MuiCheckbox-root': { pt: 0.5 } }}
            />
            <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1.5 }}>
                <Button variant="contained" disabled={!file || !isValidName || isImporting} onClick={runImport}>
                    {t`Import`}
                </Button>
                {isImporting && (
                    <Stack sx={{ flexDirection: 'row', alignItems: 'center', gap: 1 }} role="status">
                        <CircularProgress size={20} aria-hidden />
                        <Typography variant="body2">{t`Importing… This can take a while for a large library.`}</Typography>
                    </Stack>
                )}
            </Stack>
            {error && (
                <Alert severity="error" role="status">
                    {t`The backup couldn't be imported: ${error}`}
                </Alert>
            )}
        </Stack>
    );
};

/** Settings → Import from Android: the import of an Android Duskreader backup, and the images folder it uses. */
export const DuskreaderImport = () => {
    const { t } = useLingui();

    useAppTitle(t`Import from Android`);

    const { data, loading, error, refetch } = useImagesFolder();
    const [result, setResult] = useState<DuskreaderImportResult | null>(null);

    if (error && !data) {
        return (
            <EmptyViewAbsoluteCentered
                message={t`Unable to load data`}
                messageExtra={getErrorMessage(error)}
                retry={() => refetch().catch(defaultPromiseErrorHandler('DuskreaderImport::refetch'))}
            />
        );
    }

    if (loading && !data) {
        return <LoadingPlaceholder />;
    }

    return (
        <Stack sx={{ gap: 3, p: 2, maxWidth: 720, minWidth: 0 }}>
            <Typography variant="body1">
                {t`Brings in what you saved in Duskreader for Android: bookmark types, bookmarks, chapter notes, collections, PornhwaDB matches and saved images. Only what is new is added. Nothing here is deleted or overwritten, so importing the same backup twice is safe.`}
            </Typography>
            {data && <ImagesFolderSection folder={data.duskreaderImagesFolder} />}
            <BackupFileSection onImported={setResult} />
            {result && <ImportResultSection result={result} />}
        </Stack>
    );
};
