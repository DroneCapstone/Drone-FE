export type WorkReplacementPart = { name: string; quantity: string };
export type WorkReplacementParts = {
    items: WorkReplacementPart[];
    source: 'structured' | 'corrective-action' | 'unavailable';
};
type Row = Record<string, unknown>;
const asRow = (value: unknown): Row => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const field = (row: Row, ...keys: string[]): string => {
    for (const key of keys) {
        const value = row[key];
        if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) return String(value).trim();
    }
    return '';
};

/** Use explicit server rows first. Do not add the same parts again from action text. */
export function workOrderReplacementParts(work: Row, audit: Row = {}): WorkReplacementParts {
    for (const source of [work, audit]) {
        for (const key of ['parts_used', 'replacement_parts']) {
            const rows = source[key];
            if (!Array.isArray(rows)) continue;
            const items = rows.flatMap(value => {
                const row = asRow(value);
                const name = field(row, 'part_name', 'name') || field(asRow(row.part_category), 'name');
                const category = field(row, 'part_category_id');
                const quantity = field(row, 'quantity', 'quantity_used');
                if (!name && !category) return [];
                return [{ name: name || `Part category #${category}`, quantity: quantity || '—' }];
            });
            if (items.length) return { items, source: 'structured' };
        }
    }
    // Older Work Orders save the Technician's confirmed replacement note in action_taken.
    // This is reported information, not an independently verified inventory transaction.
    const action = field(work, 'action_taken', 'corrective_action') || field(audit, 'action_taken', 'corrective_action');
    const items: WorkReplacementPart[] = [];
    const seen = new Set<string>();
    for (const line of action.split(/\r?\n/)) {
        const match = /^Replaced\s+([1-9]\d*)\s+[x×]\s+(.+?)\s*$/i.exec(line.trim());
        if (!match || !Number.isSafeInteger(Number(match[1]))) continue;
        const name = match[2].trim(), quantity = match[1];
        const identity = JSON.stringify([name, quantity]);
        if (!name || seen.has(identity)) continue;
        seen.add(identity);
        items.push({ name, quantity });
    }
    return { items, source: items.length ? 'corrective-action' : 'unavailable' };
}
