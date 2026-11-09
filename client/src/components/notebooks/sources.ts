import { ACCEPT } from '@/components/chat/FileChip.tsx';
import { projectFilesOnly } from '@/components/projects/NewProjectDialog.tsx';

// What a notebook takes as a source: what a project takes (an image is read by OCR, its text kept as the source's).
export const SOURCE_ACCEPT = ACCEPT;
export const sourceFilesOnly = projectFilesOnly;
