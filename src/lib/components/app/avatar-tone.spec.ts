import { describe, expect, it } from 'vitest';
import { avatarTone } from './labels';

describe('member avatar colours', () => {
	it('gives each of junior/senior and female/male its own colour', () => {
		const tones = [
			avatarTone('senior', 'female'),
			avatarTone('senior', 'male'),
			avatarTone('junior', 'female'),
			avatarTone('junior', 'male')
		];
		expect(new Set(tones).size).toBe(4);
	});

	it('keeps the plain colour when the gender is not known', () => {
		expect(avatarTone('senior', null)).toBe(avatarTone('junior', 'other'));
		expect(avatarTone('senior', null)).not.toBe(avatarTone('senior', 'female'));
	});
});
