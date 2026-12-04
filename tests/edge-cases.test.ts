import { describe, expect, it } from 'vitest';
import { App } from 'obsidian-test-mocks/obsidian';
import { checkArchive, decodePayload, imageExtension, localTime, parsePayload, readBackup } from '../src/backup';
import { cleanHtml, entryBody, mergeSection, safeSegment, validateFilter } from '../src/model';
import { findExisting } from '../src/importer';
import DaylioBackupImportPlugin from '../src/main';
import manifest from '../manifest.json';

describe('Defensive edge cases', () => {
	it('handles UTF-8 BOM in parsePayload and decodePayload', () => {
		const payload = JSON.stringify({ version: 15, dayEntries: [] });
		expect(parsePayload(`\uFEFF${payload}`).entries).toEqual([]);
		const b64 = btoa(unescape(encodeURIComponent(`\uFEFF${payload}`)));
		const decoded = decodePayload(new TextEncoder().encode(b64));
		expect(decoded).toBe(payload);
		expect(() => decodePayload(new Uint8Array())).toThrow(/base64/i);
	});

	it('rejects NaN, negative, and mismatched archive sizes', () => {
		expect(checkArchive(Number.NaN, ['backup.daylio'], [10])).toMatch(/not valid/i);
		expect(checkArchive(-1, ['backup.daylio'], [10])).toMatch(/not valid/i);
		expect(checkArchive(10, ['backup.daylio'], [Number.NaN])).toMatch(/invalid member size/i);
		expect(checkArchive(10, ['backup.daylio'], [-5])).toMatch(/invalid member size/i);
		expect(checkArchive(10, ['backup.daylio'], [10, 20])).toMatch(/not valid/i);
	});

	it('guards NaN dates and short or null binary inputs', () => {
		expect(() => localTime(Number.NaN, 0)).toThrow(/not valid/i);
		expect(() => localTime(1700000000000, Number.NaN)).toThrow(/not valid/i);
		expect(imageExtension(new Uint8Array([0xff, 0xd8]))).toBe('');
		expect(imageExtension(null as never)).toBe('');
		expect(() => readBackup(null as never)).toThrow(/ZIP archive/i);
	});

	it('rejects impossible calendar dates in validateFilter', () => {
		expect(() => validateFilter({ from: '2024-02-31', to: '' })).toThrow(/YYYY-MM-DD/);
		expect(() => validateFilter({ from: '', to: '2023-02-29' })).toThrow(/YYYY-MM-DD/);
		expect(() => validateFilter({ from: '2024-02-29', to: '2024-03-01' })).not.toThrow();
	});

	it('handles UTF-8 BOM and CRLF/CR in mergeSection, entryBody, and findExisting', async () => {
		const bomCrlf = '\uFEFF---\r\ntitle: Daily\r\n---\r\n\r\n## Daylio\r\n\r\n- existing ^daylio-1\r\n';
		const merged = mergeSection(bomCrlf, 'Daylio', ['- first ^daylio-1', '- second ^daylio-2']);
		expect(merged.added).toBe(1);
		expect(merged.text).toContain('- second ^daylio-2');
		expect(merged.text).not.toContain('\r');
		expect(merged.text.startsWith('---\n')).toBe(true);

		expect(safeSegment(null as never)).toBe('Untitled');
		expect(safeSegment('Hello world', Number.NaN)).toBe('Hello world');
		expect(cleanHtml(null as never)).toBe('');
		expect(entryBody('Line 1\r\nLine 2\rLine 3')).toBe('Line 1\nLine 2\nLine 3');

		const app = App.createConfigured__({
			files: { 'Daylio/2023-11-19 Daylio 42.md': '\uFEFF---\r\ndaylio_id: 42\r\n---\r\n\r\nBody\r\n' },
		});
		const existing = await findExisting(app.vault as never, 'Daylio');
		expect(existing.get(42)).toBe('Daylio/2023-11-19 Daylio 42.md');
	});

	it('guards lifecycle methods after onunload', async () => {
		const app = App.createConfigured__({ files: {} });
		const plugin = new DaylioBackupImportPlugin(app as never, manifest as never);
		plugin.onunload();
		expect(plugin.openImport()).toBeNull();
		expect(await plugin.saveRules({
			useRules: false,
			nameRule: '{date} Daylio {id}',
			filter: { from: '', to: '' },
			dailyMerge: false,
			dailyFolder: 'Daily',
			dailyHeading: 'Daylio',
		})).toBe(false);
		await expect(plugin.prepare({ version: 15, entries: [], assets: [], warnings: [], photos: new Map(), missing: [], unsupported: [] })).rejects.toThrow(/unloaded/i);
	});
});
