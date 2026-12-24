import { beforeEach, describe, expect, it } from 'vitest';
import { markSent, readyToSend, enqueue, loadQueue, settle, type KeyValueStore } from './queue';

/** An in-memory stand-in for localStorage. */
function memoryStore(): KeyValueStore {
	const data = new Map<string, string>();
	return {
		getItem: (k) => data.get(k) ?? null,
		setItem: (k, v) => void data.set(k, v),
		removeItem: (k) => void data.delete(k),
		key: (i) => [...data.keys()][i] ?? null,
		get length() {
			return data.size;
		}
	};
}

let store: KeyValueStore;
let n = 0;
const ids = () => `op-${++n}`;
const mark = (memberId: string, intended: 'present' | 'absent', baseVersion = 0) => ({
	date: '2026-06-01',
	batchId: 'b1',
	sessionId: 's1',
	memberId,
	intended,
	baseVersion
});

beforeEach(() => {
	store = memoryStore();
	n = 0;
});

describe('offline attendance queue', () => {
	it('keeps queued marks across reloads, per user', () => {
		enqueue(store, 'u1', mark('m1', 'present'), ids);
		enqueue(store, 'u1', mark('m2', 'present'), ids);
		expect(loadQueue(store, 'u1').map((q) => q.memberId)).toEqual(['m1', 'm2']);
		expect(loadQueue(store, 'u2')).toEqual([]);
	});

	it('sends nothing when a mark is undone before it left the phone', () => {
		enqueue(store, 'u1', mark('m1', 'present'), ids);
		enqueue(store, 'u1', mark('m1', 'absent'), ids);
		expect(loadQueue(store, 'u1')).toEqual([]);
	});

	it('keeps an undo of a mark the server already has', () => {
		enqueue(store, 'u1', mark('m1', 'absent', 1), ids);
		expect(loadQueue(store, 'u1')).toEqual([
			expect.objectContaining({ memberId: 'm1', intended: 'absent', baseVersion: 1 })
		]);
	});

	it('drops answered marks and keeps the rest for the next try', () => {
		const first = enqueue(store, 'u1', mark('m1', 'present'), ids);
		enqueue(store, 'u1', mark('m2', 'present'), ids);
		const left = settle(store, 'u1', [
			{
				opId: first.opId,
				sessionId: 's1',
				result: 'applied',
				detail: null,
				status: 'present',
				version: 1
			}
		]);
		expect(left.map((q) => q.memberId)).toEqual(['m2']);
	});

	it('sends an undo whose earlier tick was answered without this tab hearing', () => {
		const first = enqueue(store, 'u1', mark('m1', 'present'), ids);
		markSent(store, 'u1', [first.opId]);
		const undo = enqueue(store, 'u1', mark('m1', 'absent'), ids);
		expect(readyToSend([undo])).toEqual([undo]);
	});

	it('keeps an undo made while the tick was being sent, and sends it after the answer', () => {
		const first = enqueue(store, 'u1', mark('m1', 'present'), ids);
		markSent(store, 'u1', [first.opId]);
		const undo = enqueue(store, 'u1', mark('m1', 'absent'), ids);
		const queue = loadQueue(store, 'u1');
		expect(queue).toHaveLength(2);
		expect(readyToSend(queue).map((q) => q.opId)).toEqual([first.opId]);

		const left = settle(store, 'u1', [
			{
				opId: first.opId,
				sessionId: 's1',
				result: 'applied',
				detail: null,
				status: 'present',
				version: 1
			}
		]);
		expect(left).toEqual([
			expect.objectContaining({ opId: undo.opId, baseVersion: 1, after: undefined })
		]);
	});

	it('bases a waiting undo on the device version even when the roster has moved on', () => {
		const first = enqueue(store, 'u1', mark('m1', 'present'), ids);
		markSent(store, 'u1', [first.opId]);
		enqueue(store, 'u1', mark('m1', 'absent'), ids);
		const left = settle(store, 'u1', [
			{
				opId: first.opId,
				sessionId: 's1',
				result: 'applied',
				detail: null,
				status: 'present',
				version: 3,
				followUp: 1
			}
		]);
		expect(readyToSend(left)).toMatchObject([{ baseVersion: 1 }]);
	});

	it('keeps marks that failed on the server for the next try', () => {
		const first = enqueue(store, 'u1', mark('m1', 'present'), ids);
		const left = settle(store, 'u1', [
			{
				opId: first.opId,
				sessionId: null,
				result: 'failed',
				detail: null,
				status: null,
				version: 0
			}
		]);
		expect(left.map((q) => q.opId)).toEqual([first.opId]);
	});
});
