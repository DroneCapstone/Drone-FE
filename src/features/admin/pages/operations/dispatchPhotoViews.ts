import type { EvidenceCrop } from './evidenceComposite';

export type DispatchPhotoView = { url: string; label?: string; original?: string };
type SplitPreview = (url: string) => Promise<EvidenceCrop[] | null>;

/** Per-operation, read-only view deduplication. Identical composite crops
 * have identical PNG data URLs even if their source evidence URLs differ.
 * Keep different images (and failed/CORS-blocked originals) visible. */
export async function prepareDispatchPhotoViews(urls: string[], split: SplitPreview): Promise<DispatchPhotoView[]> {
    const groups = await Promise.all([...new Set(urls)].map(async url => {
        const panels = await split(url).catch(() => null);
        return panels?.length
            ? panels.map(panel => ({ ...panel, original: url }))
            : [{ url }];
    }));
    const unique = new Map<string, DispatchPhotoView>();
    for (const view of groups.flat()) {
        if (!unique.has(view.url)) unique.set(view.url, view);
    }
    return [...unique.values()];
}
