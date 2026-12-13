/** Read-only display of the legacy two-panel JPEG produced by Technician's
 * combineDispatchProofs(). Never modify the saved evidence or upload crops. */
export type EvidenceCrop = { url: string; label: string };
const TEMPLATE_SIZE = 1280;
const PANEL_HEIGHT = 588;
const PANELS = [
    { top: 12, label: 'Drone / dispatch proof' },
    { top: 646, label: 'Consolidated packages proof' },
] as const;

function loadForPreview(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        const timer = window.setTimeout(() => { image.onload = null; image.onerror = null; reject(new Error('Preview timed out')); }, 6000);
        image.onload = () => { window.clearTimeout(timer); resolve(image); };
        image.onerror = () => { window.clearTimeout(timer); reject(new Error('Preview unavailable')); };
        // Remote evidence needs CORS permission for pixel inspection. Do not proxy or upload it.
        if (/^https?:/i.test(url)) image.crossOrigin = 'anonymous';
        image.src = url;
    });
}

/** Conservative layout check: the Technician template is square, has white
 * gutters and two left-aligned text headers above the two image panels.
 * Do not treat every square check-out image as a composite. */
function hasDispatchLayout(image: HTMLImageElement): boolean {
    const w = image.naturalWidth, h = image.naturalHeight;
    if (w < 640 || h < 640 || Math.abs(w - h) > 1 || w > 1280 || h > 1280) return false;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 640;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(image, 0, 0, 640, 640);
    const pixels = ctx.getImageData(0, 0, 640, 640).data;
    const dark = (x: number, y: number) => {
        const p = (y * 640 + x) * 4;
        return Math.min(pixels[p], pixels[p + 1], pixels[p + 2]) < 175;
    };
    function quiet(x0: number, y0: number, x1: number, y1: number) {
        let count = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (dark(x,y)) count++;
        return count / ((x1 - x0) * (y1 - y0)) < 0.002;
    }
    if (!quiet(0,0,640,4) || !quiet(0,318,640,322) || !quiet(0,636,640,640)) return false;
    ctx.font = '600 12px sans-serif';
    for (const panel of PANELS) {
        const top = panel.top / 2;
        const expected = ctx.measureText(panel.label).width;
        const right = Math.ceil(6 + expected * 1.28 + 8);
        if (!quiet(right, top, 640, top + 16)) return false;
        let minX = 640, maxX = -1, ink = 0;
        for (let y = top + 1; y < top + 16; y++) for (let x = 2; x < right; x++) {
            if (dark(x,y)) { minX = Math.min(minX,x); maxX = Math.max(maxX,x); ink++; }
        }
        const inkWidth = maxX - minX + 1;
        if (minX > 13 || minX < 3 || ink < 40 || inkWidth < expected * 0.73 || inkWidth > expected * 1.28) return false;
        // Both panels should contain visible image content, not just headers.
        if (quiet(6, top + 18, 634, top + 310)) return false;
    }
    return true;
}

export async function splitDispatchEvidence(url: string): Promise<EvidenceCrop[] | null> {
    try {
        const image = await loadForPreview(url);
        if (!hasDispatchLayout(image)) return null;
        const scale = image.naturalHeight / TEMPLATE_SIZE;
        return PANELS.map(({top,label}) => {
            // Crop the full photo panel, not the title or a guessed region of the subject.
            const y = Math.round((top + 34) * scale);
            const end = Math.round((top + 34 + PANEL_HEIGHT) * scale);
            const margin = Math.round(12 * image.naturalWidth / TEMPLATE_SIZE);
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth - 2 * margin;
            canvas.height = end - y;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Preview unavailable');
            ctx.drawImage(image, margin, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
            const result = canvas.toDataURL('image/png');
            if (!result.startsWith('data:image/png;base64,')) throw new Error('Preview unavailable');
            return {url: result, label};
        });
    } catch {
        // Unknown layout, corrupt image, or CORS: retain the original evidence.
        return null;
    }
}
