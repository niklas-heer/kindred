// Sending a file of a suggestion to the upload route (src/routes/api/suggestion-upload.$tree.$id.ts), through the shared
// sender (src/lib/file-upload.ts).
import { postFile } from '~/lib/file-upload';

export function uploadSuggestionFile(tree: string, id: string, file: File, onProgress: (share: number) => void): Promise<void> {
  return postFile<unknown>(`/api/suggestion-upload/${encodeURIComponent(tree)}/${encodeURIComponent(id)}`, file, onProgress).then(() => undefined);
}

export { FILE_ACCEPT, fileProblem, MAX_MB } from '~/lib/file-upload';
export { MAX_FILES } from '~/lib/suggestions/types';
